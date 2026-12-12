# 소개자료 pptx를 PowerPoint로 열어 PDF와 장별 검수 그림(check\sNN.png)을 만든다. 인자: -name(확장자 없는 파일 이름)
param([string]$name = "KorLawWeave_소개자료")
$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$pptx = Join-Path $here "$name.pptx"; $pdf = Join-Path $here "$name.pdf"; $out = Join-Path $here "check"
$hidden = Get-Process POWERPNT -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -eq 0 }
if ($hidden) { "창 없는 PowerPoint가 떠 있어 멈춥니다. PID: " + (($hidden | ForEach-Object Id) -join ","); exit 2 }
$wasRunning = [bool](Get-Process POWERPNT -ErrorAction SilentlyContinue)
Remove-Item -Recurse -Force $out -ErrorAction SilentlyContinue; New-Item -ItemType Directory -Force $out | Out-Null
$pp = New-Object -ComObject PowerPoint.Application
$pres = $pp.Presentations.Open($pptx, -1, 0, 0)
$pres.SaveAs($pdf, 32)
for ($i = 1; $i -le $pres.Slides.Count; $i++) { $pres.Slides.Item($i).Export((Join-Path $out ("s{0:D2}.png" -f $i)), "PNG", 1600, 900) }
"장 수 " + $pres.Slides.Count
$pres.Close()
if (-not $wasRunning) { $pp.Quit() }
"PDF " + (Get-Item $pdf).Length
