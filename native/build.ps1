$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    $compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
    $sdk = Get-ChildItem -Path "${env:ProgramFiles(x86)}\Windows Kits\10\UnionMetadata\10.*\Windows.winmd" | Sort-Object FullName -Descending | Select-Object -First 1
    if (!$sdk) {throw 'Windows SDK metadata is required for media integration'}
    & $compiler "/reference:$($sdk.FullName)" /reference:System.Runtime.dll /reference:System.Runtime.WindowsRuntime.dll /reference:System.Runtime.InteropServices.WindowsRuntime.dll /nologo /codepage:65001 /target:exe /optimize+ /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Web.Extensions.dll /out:DesktopBridge.exe DesktopBridge.cs Activities.cs PinDrag.cs
    if ($LASTEXITCODE) { throw 'Could not compile DesktopBridge' }
} finally { Pop-Location }
