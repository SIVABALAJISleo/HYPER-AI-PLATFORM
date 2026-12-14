param(
    [int]$DebounceSeconds = 5,
    [int]$MaxRetries = 3,
    [switch]$Once
)

$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $RepoRoot

$MaxFileBytes = 100MB
$BlockedPathPatterns = @(
    '(^|[\\/])\.env(\.|$)',
    '\.(pem|key|pfx|p12|crt)$',
    '(^|[\\/])node_modules([\\/]|$)',
    '(^|[\\/])\.next([\\/]|$)',
    '(^|[\\/])\.vercel([\\/]|$)'
)
$SecretPatterns = @(
    'tlm_sk_[A-Za-z0-9_\-]+',
    '(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{10,}',
    'whsec_[A-Za-z0-9]{16,}',
    '(?:ghp|gho|ghu|ghs)_[A-Za-z0-9]{20,}',
    'github_pat_[A-Za-z0-9_]{20,}',
    'AIza[0-9A-Za-z\-_]{24,}',
    'AKIA[0-9A-Z]{16}',
    'sk-proj-[A-Za-z0-9_\-]+',
    'sk-ant-[A-Za-z0-9_\-]+',
    'sk-or-v1-[A-Za-z0-9_\-]+',
    'gsk_[A-Za-z0-9_\-]+',
    'mstrl_[A-Za-z0-9_\-]+',
    '-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----'
)

function Write-SyncLog([string]$Level, [string]$Message) {
    $ts = (Get-Date).ToString("HH:mm:ss")
    Write-Host "[$ts] [$Level] $Message"
}

function Invoke-GitSync {
    $status = git status --porcelain
    if (-not $status) {
        return
    }

    git add -A | Out-Null
    $staged = git diff --cached --name-only
    if (-not $staged) {
        return
    }

    foreach ($file in $staged) {
        foreach ($pattern in $BlockedPathPatterns) {
            if ($file -match $pattern) {
                git reset HEAD -- $file | Out-Null
                Write-SyncLog "SECURITY" "Blocked sensitive/ignored file from staging: $file"
                return
            }
        }
        $fullPath = Join-Path $RepoRoot $file
        if (Test-Path $fullPath) {
            $size = (Get-Item $fullPath).Length
            if ($size -gt $MaxFileBytes) {
                git reset HEAD -- $file | Out-Null
                Write-SyncLog "SECURITY" "File exceeds GitHub 100 MB limit ($size bytes): $file. Use Git LFS."
                return
            }
        }
    }

    $diffContent = git diff --cached
    foreach ($secretRegex in $SecretPatterns) {
        if ($diffContent -match $secretRegex) {
            git reset | Out-Null
            Write-SyncLog "SECURITY" "Potential secret/API key detected in staged diff ($secretRegex). Sync aborted."
            return
        }
    }

    $fileList = ($staged | Select-Object -First 3) -join ", "
    $extraCount = ($staged | Measure-Object).Count - 3
    $commitMsg = if ($extraCount -gt 0) {
        "Auto-sync: update $fileList (+$extraCount more)"
    } else {
        "Auto-sync: update $fileList"
    }

    git commit -m $commitMsg | Out-Null
    if ($LASTEXITCODE -ne 0) {
        Write-SyncLog "ERROR" "git commit failed."
        return
    }
    Write-SyncLog "COMMIT" $commitMsg

    for ($attempt = 1; $attempt -le $MaxRetries; $attempt++) {
        git fetch origin main 2>&1 | Out-Null
        if ($LASTEXITCODE -ne 0) {
            Write-SyncLog "WARN" "git fetch origin main failed (attempt $attempt/$MaxRetries)."
            Start-Sleep -Seconds ([Math]::Pow(2, $attempt))
            continue
        }

        git rebase origin/main 2>&1 | Out-Null
        if ($LASTEXITCODE -ne 0) {
            git rebase --abort 2>&1 | Out-Null
            Write-SyncLog "CONFLICT" "Rebase conflict detected with origin/main. Aborted rebase; manual resolution required."
            return
        }

        $pushOut = git push origin main 2>&1
        if ($LASTEXITCODE -eq 0) {
            $localSha = (git rev-parse HEAD).Trim()
            $remoteSha = (git rev-parse origin/main).Trim()
            if ($localSha -eq $remoteSha) {
                Write-SyncLog "SYNCED" "Verified local main == origin/main ($localSha)."
            } else {
                Write-SyncLog "WARN" "Push succeeded but SHA mismatch: local=$localSha remote=$remoteSha"
            }
            return
        }

        Write-SyncLog "WARN" "git push failed (attempt $attempt/$MaxRetries): $pushOut"
        if ($attempt -lt $MaxRetries) {
            Start-Sleep -Seconds ([Math]::Pow(2, $attempt))
        }
    }

    Write-SyncLog "ERROR" "Push failed after $MaxRetries attempts. Local commit preserved."
}

Write-SyncLog "START" "Auto GitHub Sync active for $RepoRoot (branch: main, debounce: ${DebounceSeconds}s)"

if ($Once) {
    Invoke-GitSync
    exit 0
}

$watcher = New-Object System.IO.FileSystemWatcher
$watcher.Path = $RepoRoot
$watcher.IncludeSubdirectories = $true
$watcher.EnableRaisingEvents = $true

$lastChange = Get-Date
$pending = $false

$action = {
    $path = $Event.SourceEventArgs.FullPath
    if ($path -notmatch '(\.git|node_modules|\.next|\.vercel)[\\/]') {
        $script:lastChange = Get-Date
        $script:pending = $true
    }
}

Register-ObjectEvent $watcher Changed -Action $action | Out-Null
Register-ObjectEvent $watcher Created -Action $action | Out-Null
Register-ObjectEvent $watcher Deleted -Action $action | Out-Null
Register-ObjectEvent $watcher Renamed -Action $action | Out-Null

try {
    while ($true) {
        Start-Sleep -Seconds 1
        if ($pending -and ((Get-Date) - $lastChange).TotalSeconds -ge $DebounceSeconds) {
            $pending = $false
            Invoke-GitSync
        }
    }
} finally {
    $watcher.Dispose()
}
