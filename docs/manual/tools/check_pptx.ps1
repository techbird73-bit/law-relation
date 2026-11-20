# PowerPoint 자동화로 pptx를 열어 슬라이드마다 PNG를 만든다(검수용). 인자: pptx 경로, 출력 폴더
param([string]$file, [string]$outDir)
Remove-Item -Recurse -Force $outDir -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $outDir | Out-Null
$pp = New-Object -ComObject PowerPoint.Application
$pres = $pp.Presentations.Open($file, -1, 0, 0)
"slides=$($pres.Slides.Count)"
for ($i = 1; $i -le $pres.Slides.Count; $i++) { $pres.Slides.Item($i).Export((Join-Path $outDir ("s{0:D2}.png" -f $i)), "PNG", 1280, 720) }
$pres.Close(); $pp.Quit()
