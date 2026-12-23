//! The command line, a program of its own because the main one has no console on Windows.
//! It is only here so that Tauri puts it into the installers, next to the main one.

fn main() {
    std::process::exit(antigravity_agent_cli::run(env!("APP_IDENTIFIER")))
}
