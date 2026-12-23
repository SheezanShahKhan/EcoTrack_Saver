import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeScaledDimensions } from '../../client/src/utils/imageCompress.js';

describe('P3-T2 computeScaledDimensions', () => {
  it('scales 4000x3000 down to 1600x1200', () => {
    const out = computeScaledDimensions(4000, 3000, 1600);
    assert.equal(out.width, 1600);
    assert.equal(out.height, 1200);
  });

  it('scales portrait 3000x4000 down to 1200x1600', () => {
    const out = computeScaledDimensions(3000, 4000, 1600);
    assert.equal(out.width, 1200);
    assert.equal(out.height, 1600);
  });

  it('does not enlarge images smaller than maxEdge', () => {
    const out = computeScaledDimensions(1200, 800, 1600);
    assert.equal(out.width, 1200);
    assert.equal(out.height, 800);
  });
});
