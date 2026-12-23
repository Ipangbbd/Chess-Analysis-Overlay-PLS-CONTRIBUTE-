const PIECES = new Set('prnbqkPRNBQK');

export const STARTING_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export function validateFen(input) {
  if (typeof input !== 'string') {
    throw new TypeError('Enter a FEN position.');
  }

  const fields = input.trim().split(/\s+/);
  if (fields.length !== 6) {
    throw new Error('FEN must contain six fields: board, turn, castling, en passant, and move counters.');
  }

  const [placement, activeColor, castling, enPassant, halfmoveText, fullmoveText] = fields;
  const ranks = placement.split('/');
  if (ranks.length !== 8) {
    throw new Error('FEN board placement must contain eight ranks.');
  }

  let whiteKings = 0;
  let blackKings = 0;
  for (const rank of ranks) {
    let files = 0;
    let previousWasDigit = false;
    for (const token of rank) {
      if (/^[1-8]$/.test(token)) {
        if (previousWasDigit) {
          throw new Error('Adjacent FEN empty-square counts must be combined into one number.');
        }
        files += Number(token);
        previousWasDigit = true;
      } else if (PIECES.has(token)) {
        files += 1;
        previousWasDigit = false;
        if (token === 'K') whiteKings += 1;
        if (token === 'k') blackKings += 1;
      } else {
        throw new Error(`Invalid board-placement character: ${token}`);
      }
    }

    if (files !== 8) {
      throw new Error('Each FEN rank must describe exactly eight squares.');
    }
  }

  if (whiteKings !== 1 || blackKings !== 1) {
    throw new Error('FEN must contain exactly one king of each color.');
  }
  if (activeColor !== 'w' && activeColor !== 'b') {
    throw new Error('FEN active color must be "w" or "b".');
  }
  if (castling !== '-' && (!/^[KQkq]+$/.test(castling) || new Set(castling).size !== castling.length)) {
    throw new Error('FEN castling rights must be "-", or unique characters from KQkq.');
  }
  if (enPassant !== '-' && !/^[a-h][36]$/.test(enPassant)) {
    throw new Error('FEN en-passant square must be "-" or a square on rank 3 or 6.');
  }
  if ((activeColor === 'w' && enPassant[1] === '3') || (activeColor === 'b' && enPassant[1] === '6')) {
    throw new Error('FEN en-passant rank must be consistent with the active color.');
  }
  if (!/^\d+$/.test(halfmoveText) || !/^[1-9]\d*$/.test(fullmoveText)) {
    throw new Error('FEN move counters must be non-negative halfmoves and a positive fullmove number.');
  }

  const halfmove = Number(halfmoveText);
  const fullmove = Number(fullmoveText);
  if (!Number.isSafeInteger(halfmove) || !Number.isSafeInteger(fullmove)) {
    throw new Error('FEN move counters are too large to represent safely.');
  }

  return {
    fen: `${placement} ${activeColor} ${castling} ${enPassant} ${halfmove} ${fullmove}`,
    activeColor
  };
}
