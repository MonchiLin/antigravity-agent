# Written by .github/scripts/cask.mjs for each release.
cask "antigravity-agent" do
  arch arm: "aarch64", intel: "x64"

  version "2.0.0-beta.1"
  sha256 arm:   "ed64928b7bd391d1dfcd1df1ad6a45be52fc1166ab6326ac3a4cfe3b184a2b10",
         intel: "a74c5258c951babfa9b247e11ff363f5c2ce1a482f1f064acee5dd92c547a319"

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
