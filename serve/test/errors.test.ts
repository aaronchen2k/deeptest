import assert from 'node:assert/strict';
import {describe, it} from 'node:test';

import {errorMessage, stripAnsi} from '../src/agent/lib/errors.ts';

describe('runner error messages', () => {
  it('removes terminal color codes from Playwright errors', () => {
    const message =
      'page.goto: net::ERR_CONNECTION_REFUSED\n' +
      'Call log:\n' +
      '\u001b[2m - navigating to "https://example.test/", waiting until "load"\u001b[22m';

    assert.equal(
      errorMessage(new Error(message)),
      'page.goto: net::ERR_CONNECTION_REFUSED\n' +
        'Call log:\n' +
        ' - navigating to "https://example.test/", waiting until "load"',
    );
  });

  it('leaves ordinary error text unchanged', () => {
    assert.equal(errorMessage(new Error('普通错误')), '普通错误');
    assert.equal(stripAnsi('plain text'), 'plain text');
  });
});
