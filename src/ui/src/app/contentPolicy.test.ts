import { expect, it } from 'vitest';

import indexHtml from '../../index.html?raw';
import nginxConf from '../../nginx.conf?raw';

it('the content policy allows the inline theme script of index.html', async () => {
  const script = /<script>([\s\S]*?)<\/script>/.exec(indexHtml)?.[1];
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(script));
  const hash = btoa(String.fromCharCode(...new Uint8Array(digest)));

  expect(nginxConf).toContain(`script-src 'self' 'sha256-${hash}';`);
});
