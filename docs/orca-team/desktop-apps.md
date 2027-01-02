# Desktop apps

Orca Team has a desktop app of its own, with the team features. Get it from the
[latest release](https://github.com/deep-bhikadiya/orca-team/releases/latest), not from orca.dev: stock Orca can
connect to a team server, but has none of the team features.

| System             | File                                                                                         |
| ------------------ | -------------------------------------------------------------------------------------------- |
| Mac, Apple Silicon | `orca-team-macos-arm64.dmg`                                                                  |
| Mac, Intel         | `orca-team-macos-x64.dmg`                                                                    |
| Windows, x64       | `orca-team-windows-x64-setup.exe`                                                            |
| Windows, ARM       | `orca-team-windows-arm64-setup.exe`                                                          |
| Linux, x64         | `orca-team-linux-x64.deb`, `orca-team-linux-x64.rpm` or `orca-team-linux-x64.AppImage`       |
| Linux, ARM         | `orca-team-linux-arm64.deb`, `orca-team-linux-arm64.rpm` or `orca-team-linux-arm64.AppImage` |

The apps for Intel Macs and for Windows on ARM can be missing from a release, because GitHub has few machines to
build them on. The browser has the same team features.

**If you already have stock Orca:** this app replaces it, and keeps your settings and projects. If a package manager such
as Homebrew installed stock Orca, don't let it update Orca afterwards, because that brings stock Orca back.

## Installing

The apps aren't signed by a developer that Apple or Microsoft knows, so your system warns about them. To check that a
file is the one from the release, compare its checksum with the line in the release's `SHA256SUMS.txt`:

- macOS: `shasum -a 256 <file>`
- Windows, in PowerShell: `Get-FileHash <file>`
- Linux: `sha256sum <file>`

### macOS

1. Open the `.dmg` and drag Orca to **Applications**.
2. Open Orca. macOS says that it can't check the app. Close that message.
3. Go to **System Settings › Privacy & Security**, scroll down, and choose **Open Anyway**. The button is there for
   about an hour after you tried to open the app.

macOS asks this once for each version you install. It needs macOS 13.4 or newer.

### Windows

1. Run the `setup.exe`. Windows may say **Windows protected your PC**.
2. Choose **More info**, then **Run anyway**.
3. Choose the folder to install Orca in, or keep the one it suggests.

If the message has no **Run anyway**, Smart App Control or your company's settings block apps like this one, and
there is no exception for a single app. Use Orca in the browser on that computer.

### Linux

- Debian, Ubuntu: `sudo apt install ./orca-team-linux-x64.deb`
- Fedora, openSUSE: `sudo dnf install ./orca-team-linux-x64.rpm` or `sudo zypper install ./orca-team-linux-x64.rpm`
- Others: `chmod +x orca-team-linux-x64.AppImage`, then start it.

The command line tool is called `orca-ide` on Linux, because `orca` is the GNOME screen reader.

## Connecting to your team server

The app asks for your team server when you open it for the first time. Enter its address, such as `team.example.com`,
with your email and password. If an admin sent you an invite link, paste that instead of the address, and choose the
name, email and password for your new account.

If you skipped that, choose **Sign in** under **Settings › Your account**, or **Sign in to a team server…** on the start
page or in the menu on the Settings icon. To sign in to one more server, choose **Settings › Remote hosts › Add server ›
Sign in to a team server…**.

After you sign in, new projects open on the team server. You can change that under **Settings › Remote hosts**. If the
server is behind Cloudflare Access, the app asks for a token: [cloudflare-access.md](cloudflare-access.md).

**Log out** is in the same menu and under **Settings › Your account**. It takes the server and what the app kept of it
off this computer. Your projects, chats and running agents stay on the server.

The app never saves your password, and sends it only to the address you entered. It doesn't send it over plain `http`,
except to an address in your own network.

## Updating

The app doesn't update itself. Download the new release and install it the same way. Your settings and connections stay.

## Servers over SSH

- Every app can set up a server on a Linux computer over SSH, such as a VPS, and the Windows app also in WSL. The computer
  needs a 64-bit Intel, AMD or ARM system with glibc 2.28 or newer: Ubuntu 20.04, Debian 10, RHEL 8 and later have it.
  Alpine Linux doesn't work.
- The Mac apps can also set one up on a Mac of their own kind.
- On other computers, Orca says that the host isn't supported.
- None of this matters for a team server, which is already there.
