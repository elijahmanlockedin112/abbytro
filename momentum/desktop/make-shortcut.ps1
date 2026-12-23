# Puts a Momentum shortcut on the Desktop and in the Start menu. ASCII only.
param(
  [Parameter(Mandatory = $true)][string]$Exe,
  [Parameter(Mandatory = $true)][string]$Icon
)
$shell = New-Object -ComObject WScript.Shell
$targets = @(
  (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Momentum.lnk'),
  (Join-Path ([Environment]::GetFolderPath('Programs')) 'Momentum.lnk')
)
foreach ($t in $targets) {
  $lnk = $shell.CreateShortcut($t)
  $lnk.TargetPath = $Exe
  $lnk.WorkingDirectory = Split-Path $Exe -Parent
  $lnk.IconLocation = $Icon + ',0'
  $lnk.Description = 'Momentum: focus with the feeling of a moving car'
  $lnk.Save()
  Write-Output ("shortcut: " + $t)
}
