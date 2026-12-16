# Builds dist\Stintlab.exe – one self-contained file (no .NET install needed on the target PC).
# Requires the Microsoft Edge WebView2 Runtime on the target PC (part of Windows 11; on Windows 10 usually installed with Edge).
# Use -FrameworkDependent for a small exe that needs the .NET 10 Desktop Runtime instead.
# -Version sets the version shown in the file properties (the release workflow passes the tag, e.g. 1.2.0).
param([switch]$FrameworkDependent, [string]$Version)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$sc = if ($FrameworkDependent) { 'false' } else { 'true' }
$extra = @()
if ($Version) { $extra += "-p:Version=$Version" }
dotnet publish Stintlab.csproj -c Release -r win-x64 --self-contained $sc -p:PublishSingleFile=true -p:DebugType=none -o dist @extra
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Get-Item dist\Stintlab.exe | Select-Object FullName, @{ n = 'MB'; e = { [math]::Round($_.Length / 1MB, 1) } }
