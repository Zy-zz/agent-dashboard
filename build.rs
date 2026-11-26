use std::{env, fs, io, path::PathBuf};

fn main() -> io::Result<()> {
    let root = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    let source = root.join("src");
    for file in [
        "index.html",
        "style.css",
        "model.mjs",
        "layout.mjs",
        "app.js",
        "design.html",
        "design.css",
    ] {
        println!("cargo:rerun-if-changed=src/{file}");
    }
    println!("cargo:rerun-if-changed=build.rs");

    let css = fs::read_to_string(source.join("style.css"))?;
    let model = fs::read_to_string(source.join("model.mjs"))?.replace("export ", "");
    let layout = fs::read_to_string(source.join("layout.mjs"))?.replace("export ", "");
    let app = fs::read_to_string(source.join("app.js"))?
        .lines()
        .filter(|line| !line.starts_with("import "))
        .collect::<Vec<_>>()
        .join("\n");
    let html = fs::read_to_string(source.join("index.html"))?
        .replace(
            "<link rel=\"stylesheet\" href=\"style.css\">",
            &format!("<style>{css}</style>"),
        )
        .replace("<script type=\"module\" src=\"app.js\"></script>", "")
        .replace(
            "</body>",
            &format!("<script type=\"module\">\n{model}\n{layout}\n{app}\n</script>\n</body>"),
        );
    fs::write(
        PathBuf::from(env::var("OUT_DIR").unwrap()).join("index.html"),
        html,
    )
}
