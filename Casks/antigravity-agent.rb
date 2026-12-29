# Written by .github/scripts/cask.mjs for each release.
cask "antigravity-agent" do
  arch arm: "aarch64", intel: "x64"

  version "2.4.0"
  sha256 arm:   "4e4df95d32524af867494869cf840d6a55994bd6ca69a84140e6dab1c0655b58",
         intel: "2315ef29e7ffb57918eaab3e6f16145006700ce6020e1b060f1c72f7bb12d7a2"

  url "https://github.com/MonchiLin/antigravity-agent/releases/download/v#{version}/Antigravity.Agent_#{version}_#{arch}.dmg"
  name "Antigravity Agent"
  desc "Runs Antigravity with a separate sign-in for each Google account"
  homepage "https://github.com/MonchiLin/antigravity-agent"

  livecheck do
    url :url
    strategy :github_latest
  end

  # The app updates itself.
  auto_updates true
  depends_on :macos

  app "Antigravity Agent.app"

  uninstall quit: "com.antigravity-agent.app"

  # The accounts with their sign-ins and conversations are only deleted with --zap.
  zap trash: [
    "~/Library/Application Support/com.antigravity-agent.app",
    "~/Library/Caches/com.antigravity-agent.app",
    "~/Library/LaunchAgents/Antigravity Agent.plist",
    "~/Library/Preferences/com.antigravity-agent.app.plist",
    "~/Library/WebKit/com.antigravity-agent.app",
  ]

  caveats <<~EOS
    The app isn't signed with Apple, so macOS blocks it. Run this before you open it:
      xattr -dr com.apple.quarantine "#{appdir}/Antigravity Agent.app"
  EOS
end
