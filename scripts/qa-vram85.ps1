# Windows PowerShell 5.1 / pwsh. Uses existing QA builds; run from the repository root.
# .\scripts\qa-vram85.ps1 -CheckOnly
# .\scripts\qa-vram85.ps1 -QaScript qa-shared-real.cjs -Csv .\vram.csv
# The QA must spawn Electron directly from Node. Peaks are sampled, not continuous.
[CmdletBinding()]
param(
    [switch]$CheckOnly,
    [ValidatePattern('^qa-[a-zA-Z0-9_-]+\.cjs$')]
    [string]$QaScript = 'qa-shared-real.cjs',
    [ValidateRange(100,60000)][int]$IntervalMs = 350,
    [string]$Csv
)
$ErrorActionPreference = 'Stop'
# These are byte gauges; the raw class avoids the formatted provider's averaging delay.
$class = 'Win32_PerfRawData_GPUPerformanceCounters_GPUProcessMemory'
function Read-GpuMemoryCounters {
    Get-CimInstance -ClassName $class -OperationTimeoutSec 10 -Property Name,DedicatedUsage,SharedUsage
}
$probe = @(Read-GpuMemoryCounters)
if (!$probe.Count -or $null -eq $probe[0].DedicatedUsage -or $null -eq $probe[0].SharedUsage) {
    throw "No readable DedicatedUsage/SharedUsage counters in $class"
}
if ($CheckOnly) {
    [pscustomobject]@{ Class = $class; Instances = $probe.Count; Unit = 'bytes' }
    return
}
if ($Csv -and (Test-Path -LiteralPath $Csv)) { throw "Choose a new CSV path: $Csv" }
$scriptPath = Join-Path $PSScriptRoot $QaScript
if (!(Test-Path -LiteralPath $scriptPath -PathType Leaf)) { throw "Missing QA: $scriptPath" }
$start = New-Object System.Diagnostics.ProcessStartInfo
$start.FileName = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$start.WorkingDirectory = Split-Path -Parent $PSScriptRoot
$start.Arguments = '"' + $scriptPath + '"'
$start.UseShellExecute = $false
$start.CreateNoWindow = $true
$start.RedirectStandardOutput = $true
$start.RedirectStandardError = $true
$qa = [System.Diagnostics.Process]::Start($start)
$stdout = $qa.StandardOutput.ReadToEndAsync()
$stderr = $qa.StandardError.ReadToEndAsync()
$stats = @{}
try {
    while (!$qa.HasExited) {
        # Refresh the tree each time so GPU restarts get their own series.
        $processes = @(Get-CimInstance -ClassName Win32_Process -Filter "Name='electron.exe'" -Property ProcessId,ParentProcessId,CommandLine)
        $parents = @($processes | Where-Object { $_.ParentProcessId -eq $qa.Id } | Select-Object -ExpandProperty ProcessId)
        $gpus = @($processes | Where-Object {
            $_.ParentProcessId -in $parents -and $_.CommandLine -match '(?:^|\s)--type=gpu-process(?:\s|$)'
        })
        if ($gpus.Count) {
            $counters = @(Read-GpuMemoryCounters)
            $timestamp = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
            foreach ($gpu in $gpus) {
                $gpuId = $gpu.ProcessId
                $rows = @($counters | Where-Object { $_.Name -like "pid_${gpuId}_*" })
                if (!$rows.Count) { continue }
                # Sum adapters for this PID at this instant, never sum independent peaks.
                $dedicated = [long]0
                $shared = [long]0
                foreach ($row in $rows) {
                    if ($null -eq $row.DedicatedUsage -or $null -eq $row.SharedUsage) { throw "Missing counters for $gpuId" }
                    $dedicated += [long]$row.DedicatedUsage
                    $shared += [long]$row.SharedUsage
                }
                if ($Csv) {
                    [pscustomobject]@{
                        timestamp = $timestamp; nodePid = $qa.Id; electronPid = $gpu.ParentProcessId
                        gpuPid = $gpuId; adapters = $rows.Count; dedicatedBytes = $dedicated; sharedBytes = $shared
                    } | Export-Csv -LiteralPath $Csv -Append -NoTypeInformation -Encoding UTF8
                }
                if (!$stats.ContainsKey($gpuId)) {
                    $stats[$gpuId] = [pscustomobject]@{
                        qa = $QaScript; electronPid = $gpu.ParentProcessId; gpuPid = $gpuId
                        samples = 0; peakDedicatedMiB = 0; peakSharedMiB = 0
                    }
                }
                $s = $stats[$gpuId]
                $s.samples++
                $s.peakDedicatedMiB = [math]::Max([double]$s.peakDedicatedMiB, ($dedicated / 1MB))
                $s.peakSharedMiB = [math]::Max([double]$s.peakSharedMiB, ($shared / 1MB))
            }
        }
        [void]$qa.WaitForExit($IntervalMs)
    }
    $qa.WaitForExit()
    Write-Verbose ($stdout.Result.Trim())
    if ($stderr.Result) { Write-Warning ($stderr.Result.Trim()) }
    if ($qa.ExitCode -ne 0) { throw "QA failed ($($qa.ExitCode)): $QaScript" }
    if (!$stats.Count) { throw 'No GPU samples. Check the Electron process tree and sampling interval.' }
    $stats.Values | Sort-Object gpuPid
} finally {
    $qa.Dispose()
}
