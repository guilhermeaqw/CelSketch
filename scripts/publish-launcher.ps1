$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$repo = $env:GITHUB_REPOSITORY
$sha = $env:GITHUB_SHA
$version = (Get-Content -Raw package.json | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Expected stable version' }
$tag = "v$version"
$api = "repos/$repo"
function Confirm-CurrentVersion {
    $current = gh api "$api/releases/latest" --jq .tag_name
    if ([version]$current.TrimStart('v') -ge [version]$version) {
        Write-Host "Skipping $tag. Latest is $current."
        exit 0
    }
    if ((gh api "$api/commits/main" --jq .sha) -ne $sha) { throw 'Superseded build' }
}
Confirm-CurrentVersion
$base = "https://github.com/$repo/releases"
$root = 'verified/release-celsketch'
$dir = New-Item -ItemType Directory -Path launcher-files
Copy-Item -LiteralPath "$root/win-unpacked/resources/app.asar" -Destination "$dir/celsketch-app.asar"
Copy-Item -LiteralPath "$root/CelSketch Setup $version.exe" -Destination "$dir/CelSketch.Setup.$version.exe"
Copy-Item -LiteralPath "$root/CelSketch $version.exe" -Destination "$dir/CelSketch.$version.exe"
function Get-AssetInfo {
    foreach ($file in Get-ChildItem $dir -File) {
        if (!$file.Length) { throw "Empty file $file" }
        @{
            name = $file.Name
            size = $file.Length
            browser_download_url = "$base/download/$tag/$($file.Name)"
            digest = "sha256:$((Get-FileHash $file.FullName).Hash.ToLowerInvariant())"
        }
    }
}
$title = "CelSketch $version"
$notes = if (Test-Path "release-notes/$version.md") { Get-Content -Raw "release-notes/$version.md" } else { "Atualização do CelSketch $version." }
@{
    version = $version
    tag_name = $tag
    name = $title
    body = $notes
    published_at = [datetime]::UtcNow.ToString('o')
    html_url = "$base/tag/$tag"
    assets = @(Get-AssetInfo)
} | ConvertTo-Json -Depth 5 | Set-Content -Encoding utf8NoBOM "$dir/latest.json"
$files = @(Get-ChildItem $dir -File | ForEach-Object FullName)
gh release create $tag @files --draft --target $sha --title $title --notes $notes
$id = gh release view $tag --json databaseId --jq .databaseId
$draft = gh api "$api/releases/$id" | ConvertFrom-Json
if (!$draft.draft -or $draft.target_commitish -ne $sha -or $draft.assets.Count -ne 4) { throw 'Unexpected draft' }
foreach ($asset in Get-AssetInfo) {
    $remote = $draft.assets | Where-Object name -eq $asset.name
    if ($remote.size -ne $asset.size -or $remote.digest -ne $asset.digest) { throw "Mismatch: $($asset.name)" }
}
Confirm-CurrentVersion
gh api --method PATCH "$api/releases/$id" -F draft=false -f make_latest=true --jq .html_url
