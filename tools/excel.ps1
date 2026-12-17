# Asks Microsoft Excel every formula in test/excel.json again and rewrites its answers. Needs Windows
# with Excel. It works in a hidden blank workbook that is never saved:
#
#   powershell -ExecutionPolicy Bypass -File tools/excel.ps1
$file = Join-Path $PSScriptRoot '..\test\excel.json'
$job = [IO.File]::ReadAllText($file) | ConvertFrom-Json
$quote = { param($s) '"' + $s.Replace('\', '\\').Replace('"', '\"') + '"' }
$write = {
  param($v)
  if ($v -is [string]) { & $quote $v }
  elseif ($v -is [bool]) { "$v".ToLower() }
  elseif ($null -eq $v) { 'null' }
  else { ([double]$v).ToString('R', [Globalization.CultureInfo]::InvariantCulture) }
}
$excel = New-Object -ComObject Excel.Application
try {
  $excel.Visible = $false
  $excel.DisplayAlerts = $false
  $sheet = $excel.Workbooks.Add().Worksheets.Item(1)
  $cells = foreach ($p in $job.cells.PSObject.Properties) {
    $sheet.Range([string]$p.Name).Formula = [string]$(if ($p.Value -is [bool]) { "=$($p.Value)" } else { $p.Value })
    "$(& $quote $p.Name): $(& $write $p.Value)"
  }
  $row = 0
  $answers = foreach ($formula in $job.answers.PSObject.Properties.Name) {
    $cell = $sheet.Cells.Item(++$row, 10)
    $cell.Formula = [string]$formula
    $v = $cell.Value2
    # an error arrives as an integer, and every real number as a double
    "    $(& $quote $formula): $(if ($v -is [int]) { '{ "error": ' + (& $quote $cell.Text) + ' }' } else { & $write $v })"
  }
} finally {
  foreach ($book in @($excel.Workbooks)) { $book.Close($false) }
  $excel.Quit()
  [void][Runtime.InteropServices.Marshal]::ReleaseComObject($excel)
}
[IO.File]::WriteAllText($file, "{`n  `"cells`": { $($cells -join ', ') },`n  `"answers`": {`n$($answers -join ",`n")`n  }`n}`n")
"asked Excel $row formulas"
