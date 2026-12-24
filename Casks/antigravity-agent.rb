# Written by .github/scripts/cask.mjs for each release.
cask "antigravity-agent" do
  arch arm: "aarch64", intel: "x64"

  version "2.1.0"
  sha256 arm:   "b8c24327df11560c918a22efb19fddd27501e24fe45b33e6c4a90e3c23d65bd8",
         intel: "9f604edc2195a6c88d721cfdb993dc34717713c9abfe382ec2952af3ab820d91"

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
