# Written by .github/scripts/cask.mjs for each release.
cask "antigravity-agent" do
  arch arm: "aarch64", intel: "x64"

  version "2.0.0"
  sha256 arm:   "6a571758a318ee8f2106fea1a2d68b8773e831bf715b2048f2185e1f9401b6e2",
         intel: "81ba9a43ff8dcee8df0314ff47f5b7a81130fa02a0111ea709c0dc131d8554b0"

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
