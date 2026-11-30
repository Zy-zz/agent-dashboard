mod runtime_state;

use axum::{body::Bytes, http::header, routing::get, Router};
use std::{env, error::Error, fs, net::SocketAddr, path::PathBuf};

const DEFAULT_BIND: &str = "127.0.0.1:8767";
const USAGE: &str = "agent-dashboard [--bind IP:PORT] [--runtime-state FILE] [--altium-state FILE] [--envi-state FILE] [--tecplot-state FILE]\n\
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
    Serve(SocketAddr, Option<PathBuf>, Option<PathBuf>, Option<PathBuf>, Option<PathBuf>),
    Export(PathBuf),
    Help,
}

fn parse_args(args: &[String]) -> Result<Action, String> {
    match args {
        [flag, directory] if flag == "--export" && !directory.is_empty() => {
            return Ok(Action::Export(directory.into()));
        }
        [flag] if flag == "--help" || flag == "-h" => return Ok(Action::Help),
        _ => {}
    }
    let (mut bind, mut runtime, mut altium, mut envi, mut tecplot) = (None, None, None, None, None);
    for pair in args.chunks(2) {
        let [flag, value] = pair else {
            return Err(format!("Usage: {USAGE}"));
        };
        let option = match flag.as_str() {
            "--bind" => &mut bind,
            "--runtime-state" => &mut runtime,
            "--altium-state" => &mut altium,
            "--envi-state" => &mut envi,
            "--tecplot-state" => &mut tecplot,
            _ => return Err(format!("Usage: {USAGE}")),
        };
        if value.is_empty() || option.replace(value.as_str()).is_some() {
            return Err(format!("Usage: {USAGE}"));
        }
    }
    let address: SocketAddr = bind
        .unwrap_or(DEFAULT_BIND)
        .parse()
        .map_err(|_| "--bind requires an IP address and port, e.g. 127.0.0.1:8767")?;
    if (runtime.is_some() || altium.is_some() || envi.is_some() || tecplot.is_some()) && !address.ip().is_loopback() {
        return Err("Runtime state files require a loopback bind address".into());
    }
    if altium.is_some() && runtime.is_none() {
        return Err("--altium-state requires --runtime-state".into());
    }
    if envi.is_some() && runtime.is_none() {
        return Err("--envi-state requires --runtime-state".into());
    }
    if tecplot.is_some() && runtime.is_none() {
        return Err("--tecplot-state requires --runtime-state".into());
    }
    Ok(Action::Serve(
        address,
        runtime.map(PathBuf::from),
        altium.map(PathBuf::from),
        envi.map(PathBuf::from),
        tecplot.map(PathBuf::from),
    ))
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
        Action::Serve(address, runtime_file, altium_file, envi_file, tecplot_file) => {
            let flags = [
                (altium_file.is_some(), " data-altium=\"live\""),
                (envi_file.is_some(), " data-envi=\"live\""),
                (tecplot_file.is_some(), " data-tecplot=\"live\""),
            ];
            let index = if flags.iter().any(|(enabled, _)| *enabled) {
                let attrs: String = flags.into_iter().filter_map(|(on, flag)| on.then_some(flag)).collect();
                Bytes::from(std::str::from_utf8(LIVE_INDEX)?.replacen(
                    "data-runtime-mode=\"live\"",
                    &format!("data-runtime-mode=\"live\"{attrs}"),
                    1,
                ))
            } else if runtime_file.is_some() {
                Bytes::from_static(LIVE_INDEX)
            } else {
                Bytes::from_static(INDEX)
            };
            let root = index.clone();
            let mut app = Router::new().route(
                "/",
                get(move || async move { ([(header::CONTENT_TYPE, "text/html; charset=utf-8")], root) }),
            );
            for (name, content_type, bytes) in ASSETS {
                let bytes = if name == "index.html" { index.clone() } else { Bytes::from_static(bytes) };
                app = app.route(
                    &format!("/{name}"),
                    get(move || async move { ([(header::CONTENT_TYPE, content_type)], bytes) }),
                );
            }
            if let Some(path) = runtime_file {
                app = app.route(
                    "/api/runtime",
                    get(move || runtime_state::response(path.clone(), runtime_state::VASP_SCHEMA)),
                );
            }
            if let Some(path) = altium_file {
                app = app.route(
                    "/api/runtime/altium",
                    get(move || runtime_state::response(path.clone(), runtime_state::ALTIUM_SCHEMA)),
                );
            }
            if let Some(path) = envi_file {
                app = app.route(
                    "/api/runtime/envi",
                    get(move || runtime_state::response(path.clone(), runtime_state::ENVI_SCHEMA)),
                );
            }
            if let Some(path) = tecplot_file {
                app = app.route(
                    "/api/runtime/tecplot",
                    get(move || runtime_state::response(path.clone(), runtime_state::TECPLOT_SCHEMA)),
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
            Action::Serve(DEFAULT_BIND.parse().unwrap(), None, None, None, None)
        );
        assert_eq!(
            parse_args(&args(&["--bind", "[::1]:0"])).unwrap(),
            Action::Serve("[::1]:0".parse().unwrap(), None, None, None, None)
        );
    }

    #[test]
    fn runtime_file_is_explicit_and_loopback_only() {
        assert_eq!(
            parse_args(&args(&["--runtime-state", "state.json"])).unwrap(),
            Action::Serve(DEFAULT_BIND.parse().unwrap(), Some("state.json".into()), None, None, None)
        );
        let expected = Action::Serve("127.0.0.1:0".parse().unwrap(), Some("state.json".into()), None, None, None);
        assert_eq!(
            parse_args(&args(&["--bind", "127.0.0.1:0", "--runtime-state", "state.json"])).unwrap(),
            expected
        );
        assert_eq!(
            parse_args(&args(&["--runtime-state", "state.json", "--bind", "127.0.0.1:0"])).unwrap(),
            expected
        );
        assert_eq!(
            parse_args(&args(&["--altium-state", "altium.json", "--runtime-state", "state.json"])).unwrap(),
            Action::Serve(
                DEFAULT_BIND.parse().unwrap(),
                Some("state.json".into()),
                Some("altium.json".into()),
                None,
                None,
            )
        );
        assert_eq!(
            parse_args(&args(&["--runtime-state", "state.json", "--envi-state", "envi.json"])).unwrap(),
            Action::Serve(
                DEFAULT_BIND.parse().unwrap(),
                Some("state.json".into()),
                None,
                Some("envi.json".into()),
                None,
            )
        );
        assert_eq!(
            parse_args(&args(&["--runtime-state", "state.json", "--tecplot-state", "tecplot.json"])).unwrap(),
            Action::Serve(
                DEFAULT_BIND.parse().unwrap(),
                Some("state.json".into()),
                None,
                None,
                Some("tecplot.json".into()),
            )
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
            vec!["--altium-state", "altium.json"],
            vec!["--altium-state", "altium.json", "--bind", "0.0.0.0:8767"],
            vec!["--altium-state", "one.json", "--altium-state", "two.json"],
            vec!["--envi-state", "envi.json"],
            vec!["--tecplot-state", "tecplot.json"],
            vec!["--runtime-state", "state.json", "--tecplot-state", "tecplot.json", "--bind", "0.0.0.0:8767"],
            vec!["--runtime-state", "state.json", "--tecplot-state", "one.json", "--tecplot-state", "two.json"],
            vec!["--runtime-state", "state.json", "--envi-state", "envi.json", "--bind", "0.0.0.0:8767"],
            vec!["--runtime-state", "state.json", "--envi-state", "one.json", "--envi-state", "two.json"],
        ] {
            assert!(parse_args(&args(&values)).is_err());
        }
        assert_eq!(
            parse_args(&args(&["--export", "dist"])).unwrap(),
            Action::Export("dist".into())
        );
    }
}
