fn main() {
    // The command line looks for the app's data without starting Tauri.
    let config = std::fs::read_to_string("tauri.conf.json").expect("tauri.conf.json");
    let identifier = |text: &str| {
        let config: serde_json::Value = serde_json::from_str(text).expect("valid configuration");
        config["identifier"].as_str().map(str::to_owned)
    };
    let changed = std::env::var("TAURI_CONFIG")
        .ok()
        .and_then(|text| identifier(&text));
    let identifier = changed.or_else(|| identifier(&config)).expect("identifier");
    println!("cargo:rustc-env=APP_IDENTIFIER={identifier}");

    tauri_build::build()
}
