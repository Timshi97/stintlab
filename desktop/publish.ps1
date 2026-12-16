# Builds dist\Stintlab.exe – one self-contained file (no .NET install needed on the target PC).
# Requires the Microsoft Edge WebView2 Runtime on the target PC (part of Windows 11; on Windows 10 usually installed with Edge).
# Use -FrameworkDependent for a small exe that needs the .NET 10 Desktop Runtime instead.
param([switch]$FrameworkDependent)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$sc = if ($FrameworkDependent) { 'false' } else { 'true' }
dotnet publish Stintlab.csproj -c Release -r win-x64 --self-contained $sc -p:PublishSingleFile=true -p:DebugType=none -o dist
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Get-Item dist\Stintlab.exe | Select-Object FullName, @{ n = 'MB'; e = { [math]::Round($_.Length / 1MB, 1) } }
