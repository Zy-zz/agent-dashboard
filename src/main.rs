mod runtime_state;

use axum::{http::header, routing::get, Router};
use std::{env, error::Error, fs, net::SocketAddr, path::PathBuf};

const DEFAULT_BIND: &str = "127.0.0.1:8767";
const USAGE: &str = "agent-dashboard [--bind IP:PORT] [--runtime-state FILE]\n\
                     agent-dashboard [--export DIRECTORY | --help]";
const INDEX: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/index.html"));
const LIVE_INDEX: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/live-index.html"));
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
    Serve(SocketAddr, Option<PathBuf>),
    Export(PathBuf),
    Help,
}

fn serve_args(address: &str, state: Option<&String>) -> Result<Action, String> {
    let address: SocketAddr = address
        .parse()
        .map_err(|_| "--bind requires an IP address and port, e.g. 127.0.0.1:8767")?;
    if let Some(file) = state {
        if file.is_empty() || !address.ip().is_loopback() {
            return Err("--runtime-state requires a file and a loopback bind address".into());
        }
    }
    Ok(Action::Serve(address, state.map(|file| PathBuf::from(file.as_str()))))
}

fn parse_args(args: &[String]) -> Result<Action, String> {
    match args {
        [] => serve_args(DEFAULT_BIND, None),
        [flag, address] if flag == "--bind" => serve_args(address, None),
        [flag, file] if flag == "--runtime-state" => serve_args(DEFAULT_BIND, Some(file)),
        [bind, address, runtime, file] if bind == "--bind" && runtime == "--runtime-state" => {
            serve_args(address, Some(file))
        }
        [runtime, file, bind, address] if runtime == "--runtime-state" && bind == "--bind" => {
            serve_args(address, Some(file))
        }
        [flag, directory] if flag == "--export" && !directory.is_empty() => {
            Ok(Action::Export(directory.into()))
        }
        [flag] if flag == "--help" || flag == "-h" => Ok(Action::Help),
        _ => Err(format!("Usage: {USAGE}")),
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
            println!("{USAGE}");
            println!("Default: http://{DEFAULT_BIND}/; all assets are embedded.");
        }
        Action::Serve(address, runtime_file) => {
            let index = if runtime_file.is_some() { LIVE_INDEX } else { INDEX };
            let mut app = Router::new().route(
                "/",
                get(move || async move { ([(header::CONTENT_TYPE, "text/html; charset=utf-8")], index) }),
            );
            for (name, content_type, bytes) in ASSETS {
                let bytes = if name == "index.html" { index } else { bytes };
                app = app.route(
                    &format!("/{name}"),
                    get(move || async move { ([(header::CONTENT_TYPE, content_type)], bytes) }),
                );
            }
            if let Some(path) = runtime_file {
                app = app.route("/api/runtime", get(move || runtime_state::response(path.clone())));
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
            Action::Serve(DEFAULT_BIND.parse().unwrap(), None)
        );
        assert_eq!(
            parse_args(&args(&["--bind", "[::1]:0"])).unwrap(),
            Action::Serve("[::1]:0".parse().unwrap(), None)
        );
    }

    #[test]
    fn runtime_file_is_explicit_and_loopback_only() {
        assert_eq!(
            parse_args(&args(&["--runtime-state", "state.json"])).unwrap(),
            Action::Serve(DEFAULT_BIND.parse().unwrap(), Some("state.json".into()))
        );
        let expected = Action::Serve("127.0.0.1:0".parse().unwrap(), Some("state.json".into()));
        assert_eq!(
            parse_args(&args(&["--bind", "127.0.0.1:0", "--runtime-state", "state.json"])).unwrap(),
            expected
        );
        assert_eq!(
            parse_args(&args(&["--runtime-state", "state.json", "--bind", "127.0.0.1:0"])).unwrap(),
            expected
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
            vec!["--runtime-state"],
            vec!["--runtime-state", ""],
            vec!["--runtime-state", "state.json", "--bind", "0.0.0.0:8767"],
            vec!["--runtime-state", "state.json", "--export", "dist"],
        ] {
            assert!(parse_args(&args(&values)).is_err());
        }
        assert_eq!(
            parse_args(&args(&["--export", "dist"])).unwrap(),
            Action::Export("dist".into())
        );
    }
}
