import test from 'node:test';
import assert from 'node:assert/strict';
import { STARTING_FEN, validateFen } from '../src/fen.js';

test('accepts and normalizes a standard starting FEN', () => {
  assert.deepEqual(validateFen(` ${STARTING_FEN} `), {
    fen: STARTING_FEN,
    activeColor: 'w'
  });
});

test('rejects malformed ranks and missing kings', () => {
  assert.throws(() => validateFen('8/8/8/8/8/8/8/7 w - - 0 1'), /exactly eight squares/);
  assert.throws(() => validateFen('44/8/8/8/8/8/8/4K2k w - - 0 1'), /Adjacent FEN/);
  assert.throws(() => validateFen('8/8/8/8/8/8/8/4K3 w - - 0 1'), /one king of each color/);
});

test('rejects invalid active color, castling and en-passant fields', () => {
  assert.throws(() => validateFen(STARTING_FEN.replace(' w ', ' x ')), /active color/);
  assert.throws(() => validateFen(STARTING_FEN.replace('KQkq', 'KK')), /castling rights/);
  assert.throws(() => validateFen(STARTING_FEN.replace(' - 0 1', ' e4 0 1')), /en-passant square/);
  assert.throws(() => validateFen(STARTING_FEN.replace(' w KQkq - ', ' w KQkq e3 ')), /consistent with the active color/);
  assert.throws(() => validateFen(STARTING_FEN.replace(' 0 1', ' 0 999999999999999999999')), /too large/);
});
