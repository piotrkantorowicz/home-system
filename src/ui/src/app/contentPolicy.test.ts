import { expect, it } from 'vitest';

import indexHtml from '../../index.html?raw';
import nginxConf from '../../nginx.conf?raw';

it('the content policy allows the inline theme script of index.html', async () => {
  const page = new DOMParser().parseFromString(indexHtml, 'text/html');
  const script = page.querySelector('script:not([src])')?.textContent ?? '';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(script));
  const hash = btoa(String.fromCharCode(...new Uint8Array(digest)));

  expect(nginxConf).toContain(`script-src 'self' 'sha256-${hash}';`);
});
