const { test } = require('node:test');
const assert = require('node:assert/strict');
const { hasVerifiedSource, verifiedDownloadPath } = require('../src/components/launcherUpdateIntegrity.ts');

test('the launcher requires a valid manifest hash and explicit verification', () => {
  const asset = { assetUrl: 'https://example.invalid/app', assetName: 'app' };
  assert.equal(hasVerifiedSource(null), false);
  for (const assetSha256 of [undefined, '', '0'.repeat(63), 'x'.repeat(64)]) {
    assert.equal(hasVerifiedSource({...asset, assetSha256}), false);
  }
  assert.equal(hasVerifiedSource({...asset, assetSha256:'a'.repeat(64)}), true);
  const download = {ok:true, filePath:'app'};
  assert.equal(verifiedDownloadPath(download), null);
  assert.equal(verifiedDownloadPath({...download, sha256Verified:false}), null);
  assert.equal(verifiedDownloadPath({...download, sha256Verified:true}), 'app');
});
