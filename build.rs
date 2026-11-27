use std::{env, fs, io, path::PathBuf};

fn main() -> io::Result<()> {
    let root = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    let source = root.join("src");
    for file in [
        "index.html",
        "style.css",
        "model.mjs",
        "layout.mjs",
        "runtime.mjs",
        "app.js",
        "workflow.json",
        "design.html",
        "design.css",
    ] {
        println!("cargo:rerun-if-changed=src/{file}");
    }
    println!("cargo:rerun-if-changed=build.rs");

    let css = fs::read_to_string(source.join("style.css"))?.replace("\r\n", "\n");
    let workflow = fs::read_to_string(source.join("workflow.json"))?
        .replace("\r\n", "\n")
        .replace('<', "\\u003c");
    let mut scripts = Vec::new();
    for name in ["model.mjs", "layout.mjs", "runtime.mjs", "app.js"] {
        let script = fs::read_to_string(source.join(name))?
            .lines()
            .filter(|line| !line.starts_with("import "))
            .map(|line| line.strip_prefix("export ").unwrap_or(line))
            .collect::<Vec<_>>()
            .join("\n");
        scripts.push(script);
    }
    let scripts = scripts.join("\n");
    let html = fs::read_to_string(source.join("index.html"))?
        .replace("\r\n", "\n")
        .replace(
            "<link rel=\"stylesheet\" href=\"style.css\">",
            &format!("<style>{css}</style>"),
        )
        .replace("<script type=\"module\" src=\"app.js\"></script>", "")
        .replace(
            "id=\"workflow-definition\">[]</script>",
            &format!("id=\"workflow-definition\">{workflow}</script>"),
        )
        .replace(
            "</body>",
            &format!("<script type=\"module\">\n{scripts}\n</script>\n</body>"),
        );
    let out = PathBuf::from(env::var("OUT_DIR").unwrap());
    fs::write(out.join("index.html"), &html)?;
    let live = html.replacen("data-runtime-mode=\"demo\"", "data-runtime-mode=\"live\"", 1);
    fs::write(out.join("live-index.html"), &live)?;
    fs::write(
        out.join("altium-index.html"),
        live.replacen(
            "data-runtime-mode=\"live\"",
            "data-runtime-mode=\"live\" data-altium=\"live\"",
            1,
        ),
    )
}
