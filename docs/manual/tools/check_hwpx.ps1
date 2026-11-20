# 한글 자동화로 HWPX를 열어 쪽 수를 세고 쪽마다 PNG를 만든다(검수용). 인자: hwpx 경로, 출력 폴더, [다시저장 경로]
param([string]$file, [string]$outDir, [string]$resave = "")
Add-Type -AssemblyName System.Drawing
Remove-Item -Recurse -Force $outDir -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $outDir | Out-Null
$h = New-Object -ComObject HWPFrame.HwpObject
$ok = $h.Open($file, "HWPX", "forceopen:true")
"open=$ok pages=$($h.PageCount)"
for ($i = 0; $i -lt $h.PageCount; $i++) { $null = $h.CreatePageImage((Join-Path $outDir ("p{0:D3}.bmp" -f ($i + 1))), $i, 70, 24, "bmp") }
if ($resave) { "resave=" + $h.SaveAs($resave, "HWPX", "") }
$h.Clear(1); $h.Quit()
Get-ChildItem $outDir -Filter *.bmp | ForEach-Object { $b = [System.Drawing.Image]::FromFile($_.FullName); $b.Save(($_.FullName -replace '\.bmp$', '.png'), [System.Drawing.Imaging.ImageFormat]::Png); $b.Dispose(); Remove-Item $_.FullName }
