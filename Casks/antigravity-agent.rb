# Written by .github/scripts/cask.mjs for each release.
cask "antigravity-agent" do
  arch arm: "aarch64", intel: "x64"

  version "2.3.1"
  sha256 arm:   "f5c2c6bbe1f745eb694bce8ef3d7b0ae692037b884a47f3eb6f35707102186dd",
         intel: "482eae39d2c7255a99210ed62ede0f4dfecb1262dea2af12c96c9fb98c441a41"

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
