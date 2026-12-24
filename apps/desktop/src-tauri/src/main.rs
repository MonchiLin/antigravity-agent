#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Started by the app itself, to find a terminal.
    #[cfg(windows)]
    if antigravity_agent_core::focus::mark_title(&std::env::args().collect::<Vec<_>>()) {
        return;
    }
    antigravity_agent_lib::run()
}
