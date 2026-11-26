use axum::{http::header, routing::get, Router};
use std::{env, error::Error, fs, net::SocketAddr, path::PathBuf};

const INDEX: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/index.html"));
const ASSETS: [(&str, &str, &[u8]); 3] = [
    ("index.html", "text/html; charset=utf-8", INDEX),
    (
        "design.html",
        "text/html; charset=utf-8",
        include_bytes!("design.html"),
    ),
    (
        "design.css",
        "text/css; charset=utf-8",
        include_bytes!("design.css"),
    ),
];

#[derive(Debug, PartialEq)]
enum Action {
    Serve(SocketAddr),
    Export(PathBuf),
    Help,
}

fn parse_args(args: &[String]) -> Result<Action, String> {
    match args {
        [] => Ok(Action::Serve("127.0.0.1:8767".parse().unwrap())),
        [flag, address] if flag == "--bind" => address
            .parse()
            .map(Action::Serve)
            .map_err(|_| "--bind requires an IP address and port, e.g. 127.0.0.1:8767".into()),
        [flag, directory] if flag == "--export" && !directory.is_empty() => {
            Ok(Action::Export(directory.into()))
        }
        [flag] if flag == "--help" || flag == "-h" => Ok(Action::Help),
        _ => Err("Usage: agent-dashboard [--bind IP:PORT | --export DIRECTORY | --help]".into()),
    }
}

#[tokio::main(flavor = "current_thread")]
async fn main() -> Result<(), Box<dyn Error>> {
    match parse_args(&env::args().skip(1).collect::<Vec<_>>())? {
        Action::Export(directory) => {
            fs::create_dir_all(&directory)?;
            for (name, _, bytes) in ASSETS {
                fs::write(directory.join(name), bytes)?;
            }
            println!("Exported dashboard to {}", directory.display());
        }
        Action::Help => {
            println!("agent-dashboard [--bind IP:PORT | --export DIRECTORY | --help]");
            println!("Default: http://127.0.0.1:8767/; all assets are embedded.");
        }
        Action::Serve(address) => {
            let mut app = Router::new().route(
                "/",
                get(|| async { ([(header::CONTENT_TYPE, "text/html; charset=utf-8")], INDEX) }),
            );
            for (name, content_type, bytes) in ASSETS {
                app = app.route(
                    &format!("/{name}"),
                    get(move || async move { ([(header::CONTENT_TYPE, content_type)], bytes) }),
                );
            }
            let listener = tokio::net::TcpListener::bind(address).await?;
            println!("Agent Dashboard: http://{}/", listener.local_addr()?);
            axum::serve(listener, app).await?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(values: &[&str]) -> Vec<String> {
        values.iter().map(|v| v.to_string()).collect()
    }

    #[test]
    fn defaults_to_loopback_and_accepts_explicit_addresses() {
        assert_eq!(
            parse_args(&[]).unwrap(),
            Action::Serve("127.0.0.1:8767".parse().unwrap())
        );
        assert_eq!(
            parse_args(&args(&["--bind", "[::1]:0"])).unwrap(),
            Action::Serve("[::1]:0".parse().unwrap())
        );
    }

    #[test]
    fn rejects_invalid_or_incomplete_options() {
        for values in [
            vec!["--bind"],
            vec!["--bind", "example.com:8767"],
            vec!["--export", ""],
            vec!["--unknown"],
            vec!["--export", "dist", "extra"],
        ] {
            assert!(parse_args(&args(&values)).is_err());
        }
        assert_eq!(
            parse_args(&args(&["--export", "dist"])).unwrap(),
            Action::Export("dist".into())
        );
    }
}
