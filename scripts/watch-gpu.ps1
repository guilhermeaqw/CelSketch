# Run alongside bench-interaction.cjs --memory using a fresh log path.
param([Parameter(Mandatory)][string]$Log)
$ErrorActionPreference = 'Stop'
if (Test-Path -LiteralPath "$Log.gpu.csv") { throw 'Use a fresh benchmark log path' }
$count = 0
$until = [datetime]::UtcNow.AddSeconds(115)
while ([datetime]::UtcNow -lt $until) {
    Start-Sleep -Milliseconds 350
    if (!$gpuId) {
        if (!(Test-Path -LiteralPath $Log)) { continue }
        $entry = Select-String -LiteralPath $Log -Pattern '^gpu-pid (\d+)$' | Select-Object -Last 1
        if (!$entry) { continue }
        $gpuId = [int]$entry.Matches[0].Groups[1].Value
    }
    if (!(Get-Process -Id $gpuId -ErrorAction SilentlyContinue)) {
        if (!$count) { throw "No memory samples for GPU PID $gpuId" }
        Start-Sleep -Milliseconds 500
        if (!(Select-String -LiteralPath $Log -Pattern "^gpu-complete $gpuId$" -Quiet)) {
            throw "Incomplete benchmark or GPU process restart for PID $gpuId"
        }
        return
    }
    $start = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    $samples = Get-CimInstance -OperationTimeoutSec 12 -ClassName Win32_PerfFormattedData_GPUPerformanceCounters_GPUProcessMemory |
        Where-Object { $_.Name -like "pid_$($gpuId)_*" }
    $now = [math]::Round(($start + [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()) / 2)
    foreach ($sample in $samples) {
        $count++
        [pscustomobject]@{
            timestamp = $now
            instance = $sample.Name
            dedicatedBytes = $sample.DedicatedUsage
            sharedBytes = $sample.SharedUsage
        } | Export-Csv -LiteralPath "$Log.gpu.csv" -Append
    }
}
throw "GPU sampling timed out after $count samples"
