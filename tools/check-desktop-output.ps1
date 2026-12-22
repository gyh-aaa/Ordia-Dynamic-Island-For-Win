param([Parameter(Mandatory=$true)][string]$OutputDirectory)
$ErrorActionPreference = 'Stop'
# electron-builder clears its output directory before copying the new runtime.
# Fail before that cleanup if Windows is still using the previous build.
foreach ($relative in @('icudtl.dat','resources\app.asar','resources\native\DesktopBridge.exe')) {
    $file = Join-Path $OutputDirectory $relative
    if (Test-Path -LiteralPath $file -PathType Leaf) {
        try {
            $stream = [IO.File]::Open((Resolve-Path -LiteralPath $file).Path, 'Open', 'ReadWrite', 'None')
            $stream.Dispose()
        } catch {
            throw "Cannot replace $file. Quit the tray app or choose a different build directory."
        }
    }
}
