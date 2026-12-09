import { describe, expect, it } from 'vitest';
import { toAssetUrl } from '../shared/api';
import { assetUrlToPath } from './asset-url';

describe('asset URLs', () => {
  it.each(['/Users/me/docs/image.png', '/Users/me/My Docs/ünïcode #1 100%.png', '/tmp/a?b.png'])(
    'round-trips %s',
    (p) => {
      expect(assetUrlToPath(toAssetUrl(p), 'darwin')).toBe(p);
    },
  );

  it('round-trips Windows paths', () => {
    expect(assetUrlToPath(toAssetUrl('C:\\Users\\me\\a b.png'), 'win32')).toBe('C:\\Users\\me\\a b.png');
  });

  it('resolves .. before the grant check sees the path', () => {
    expect(assetUrlToPath('lectern-asset://local/Users/me/docs/%2E%2E/%2E%2E/secret.png', 'darwin')).toBe(
      '/Users/secret.png',
    );
  });

  it('rejects other schemes, hosts, malformed escapes and NUL bytes', () => {
    expect(assetUrlToPath('file:///etc/passwd', 'darwin')).toBeNull();
    expect(assetUrlToPath('lectern-asset://evil/etc/passwd', 'darwin')).toBeNull();
    expect(assetUrlToPath('lectern-asset://local/%E0%A4%A', 'darwin')).toBeNull();
    expect(assetUrlToPath('lectern-asset://local/a%00b.png', 'darwin')).toBeNull();
    expect(assetUrlToPath('not a url', 'darwin')).toBeNull();
  });
});
