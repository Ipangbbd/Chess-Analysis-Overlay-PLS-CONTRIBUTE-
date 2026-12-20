/**
 * Lightweight ECO Opening Prefix Dictionary & FEN/Move Matcher.
 * Exposes window.ChessOpenings with lazy FEN indexing via chess.js when available.
 */
(function (root) {
  'use strict';

  /**
   * Each entry: [eco, name, sanMoves]
   * Covering major 1.e4, 1.d4, 1.c4, 1.Nf3, and flank systems (~135 lines).
   */
  const RAW_OPENINGS = [
    // --- King's Pawn (1.e4) ---
    ['B00', "King's Pawn Opening", 'e4'],
    ['B00', 'Nimzowitsch Defense', 'e4 Nc6'],
    ['B00', 'Owen Defense', 'e4 b6'],
    ['B00', 'Modern Defense', 'e4 g6'],
    ['B00', 'St. George Defense', 'e4 a6'],
    ['B01', 'Scandinavian Defense', 'e4 d5'],
    ['B01', 'Scandinavian Defense: Main Line', 'e4 d5 exd5 Qxd5'],
    ['B01', 'Scandinavian Defense: Modern Variation', 'e4 d5 exd5 Nf6'],
    ['B02', 'Alekhine Defense', 'e4 Nf6'],
    ['B03', 'Alekhine Defense: Four Pawns Attack', 'e4 Nf6 e5 Nd5 d4 d6 c4 Nb6 f4'],
    ['B04', 'Alekhine Defense: Modern Variation', 'e4 Nf6 e5 Nd5 d4 d6 Nf3'],
    ['B06', 'Modern Defense: Standard Line', 'e4 g6 d4 Bg7'],
    ['B07', 'Pirc Defense', 'e4 d6 d4 Nf6'],
    ['B08', 'Pirc Defense: Classical Variation', 'e4 d6 d4 Nf6 Nc3 g6 Nf3 Bg7'],
    ['B09', 'Pirc Defense: Austrian Attack', 'e4 d6 d4 Nf6 Nc3 g6 f4'],

    // Caro-Kann (B10–B19)
    ['B10', 'Caro-Kann Defense', 'e4 c6'],
    ['B12', 'Caro-Kann Defense: Advance Variation', 'e4 c6 d4 d5 e5'],
    ['B12', 'Caro-Kann Defense: Fantasy Variation', 'e4 c6 d4 d5 f3'],
    ['B13', 'Caro-Kann Defense: Exchange Variation', 'e4 c6 d4 d5 exd5 cxd5'],
    ['B14', 'Caro-Kann Defense: Panov Attack', 'e4 c6 d4 d5 exd5 cxd5 c4'],
    ['B15', 'Caro-Kann Defense: Main Line', 'e4 c6 d4 d5 Nc3'],
    ['B17', 'Caro-Kann Defense: Steinitz Variation', 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nd7'],
    ['B18', 'Caro-Kann Defense: Classical Variation', 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5'],
    ['B19', 'Caro-Kann Defense: Classical Main Line', 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6 Nf3 Nd7'],

    // Sicilian (B20–B99)
    ['B20', 'Sicilian Defense', 'e4 c5'],
    ['B21', 'Sicilian Defense: Smith-Morra Gambit', 'e4 c5 d4 cxd4 c3'],
    ['B22', 'Sicilian Defense: Alapin Variation', 'e4 c5 c3'],
    ['B23', 'Sicilian Defense: Closed', 'e4 c5 Nc3'],
    ['B27', 'Sicilian Defense: Hyperaccelerated Dragon', 'e4 c5 Nf3 g6'],
    ['B30', 'Sicilian Defense: Old Sicilian', 'e4 c5 Nf3 Nc6'],
    ['B31', 'Sicilian Defense: Rossolimo Variation', 'e4 c5 Nf3 Nc6 Bb5'],
    ['B32', 'Sicilian Defense: Kalashnikov', 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 e5'],
    ['B33', 'Sicilian Defense: Sveshnikov Variation', 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5'],
    ['B35', 'Sicilian Defense: Accelerated Dragon', 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 g6 Nc3 Bg7'],
    ['B40', 'Sicilian Defense: French Variation', 'e4 c5 Nf3 e6'],
    ['B41', 'Sicilian Defense: Kan Variation', 'e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6'],
    ['B44', 'Sicilian Defense: Taimanov Variation', 'e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6'],
    ['B50', 'Sicilian Defense: Modern Variations', 'e4 c5 Nf3 d6'],
    ['B51', 'Sicilian Defense: Moscow Variation', 'e4 c5 Nf3 d6 Bb5+'],
    ['B56', 'Sicilian Defense: Classical Setup', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3'],
    ['B60', 'Sicilian Defense: Richter-Rauzer', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 Nc6 Bg5'],
    ['B70', 'Sicilian Defense: Dragon Variation', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6'],
    ['B76', 'Sicilian Defense: Dragon, Yugoslav Attack', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be3 Bg7 f3'],
    ['B80', 'Sicilian Defense: Scheveningen Variation', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 e6'],
    ['B90', 'Sicilian Defense: Najdorf Variation', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6'],
    ['B92', 'Sicilian Defense: Najdorf, Opocensky', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be2'],
    ['B96', 'Sicilian Defense: Najdorf, Bg5', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Bg5'],

    // French (C00–C19)
    ['C00', 'French Defense', 'e4 e6'],
    ['C01', 'French Defense: Exchange Variation', 'e4 e6 d4 d5 exd5 exd5'],
    ['C02', 'French Defense: Advance Variation', 'e4 e6 d4 d5 e5'],
    ['C03', 'French Defense: Tarrasch Variation', 'e4 e6 d4 d5 Nd2'],
    ['C05', 'French Defense: Tarrasch, Closed', 'e4 e6 d4 d5 Nd2 Nf6'],
    ['C10', 'French Defense: Rubinstein Variation', 'e4 e6 d4 d5 Nc3 dxe4'],
    ['C11', 'French Defense: Classical Variation', 'e4 e6 d4 d5 Nc3 Nf6'],
    ['C15', 'French Defense: Winawer Variation', 'e4 e6 d4 d5 Nc3 Bb4'],

    // Open Games (C20–C99)
    ['C20', "Open Game (1.e4 e5)", 'e4 e5'],
    ['C21', 'Danish Gambit', 'e4 e5 d4 exd4 c3'],
    ['C23', "Bishop's Opening", 'e4 e5 Bc4'],
    ['C25', 'Vienna Game', 'e4 e5 Nc3'],
    ['C30', "King's Gambit", 'e4 e5 f4'],
    ['C33', "King's Gambit Accepted", 'e4 e5 f4 exf4'],
    ['C40', "King's Knight Opening", 'e4 e5 Nf3'],
    ['C41', 'Philidor Defense', 'e4 e5 Nf3 d6'],
    ['C42', "Petrov's Defense", 'e4 e5 Nf3 Nf6'],
    ['C44', 'Scotch Game', 'e4 e5 Nf3 Nc6 d4'],
    ['C45', 'Scotch Game: Main Line', 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4'],
    ['C46', 'Three Knights Opening', 'e4 e5 Nf3 Nc6 Nc3'],
    ['C47', 'Four Knights Game', 'e4 e5 Nf3 Nc6 Nc3 Nf6'],
    ['C50', 'Italian Game', 'e4 e5 Nf3 Nc6 Bc4'],
    ['C51', 'Evans Gambit', 'e4 e5 Nf3 Nc6 Bc4 Bc5 b4'],
    ['C53', 'Italian Game: Giuoco Piano', 'e4 e5 Nf3 Nc6 Bc4 Bc5'],
    ['C54', 'Italian Game: Giuoco Pianissimo', 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3'],
    ['C55', 'Italian Game: Two Knights Defense', 'e4 e5 Nf3 Nc6 Bc4 Nf6'],
    ['C57', 'Italian Game: Fried Liver Attack', 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5'],
    ['C60', 'Ruy Lopez', 'e4 e5 Nf3 Nc6 Bb5'],
    ['C65', 'Ruy Lopez: Berlin Defense', 'e4 e5 Nf3 Nc6 Bb5 Nf6'],
    ['C68', 'Ruy Lopez: Exchange Variation', 'e4 e5 Nf3 Nc6 Bb5 a6 Bxc6'],
    ['C70', 'Ruy Lopez: Morphy Defense', 'e4 e5 Nf3 Nc6 Bb5 a6'],
    ['C77', 'Ruy Lopez: Morphy Defense, Main Line', 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6'],
    ['C84', 'Ruy Lopez: Closed', 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7'],
    ['C89', 'Ruy Lopez: Marshall Attack', 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 O-O c3 d5'],
    ['C92', 'Ruy Lopez: Closed, Zaitsev/Main Line', 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3'],

    // --- Queen's Pawn (1.d4) ---
    ['D00', "Queen's Pawn Game", 'd4'],
    ['D00', 'London System', 'd4 d5 Bf4'],
    ['D00', 'London System: Nf3 Setup', 'd4 d5 Nf3 Nf6 Bf4'],
    ['D01', 'Richter-Veresov Attack', 'd4 d5 Nc3 Nf6 Bg5'],
    ['D02', 'London System: Accelerated', 'd4 Nf6 Bf4'],
    ['D02', 'Colle System', 'd4 d5 Nf3 Nf6 e3'],
    ['D05', 'Colle-Zukertort System', 'd4 d5 Nf3 Nf6 e3 e6 Bd3 c5 b3'],
    ['D06', "Queen's Gambit", 'd4 d5 c4'],
    ['D07', 'Chigorin Defense', 'd4 d5 c4 Nc6'],
    ['D08', 'Albin Countergambit', 'd4 d5 c4 e5'],
    ['D10', 'Slav Defense', 'd4 d5 c4 c6'],
    ['D11', 'Slav Defense: Modern Line', 'd4 d5 c4 c6 Nf3 Nf6'],
    ['D15', 'Slav Defense: Three Knights', 'd4 d5 c4 c6 Nf3 Nf6 Nc3'],
    ['D17', 'Slav Defense: Czech Variation', 'd4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4 a4 Bf5'],
    ['D20', "Queen's Gambit Accepted", 'd4 d5 c4 dxc4'],
    ['D26', "Queen's Gambit Accepted: Classical", 'd4 d5 c4 dxc4 Nf3 Nf6 e3 e6 Bxc4 c5'],
    ['D30', "Queen's Gambit Declined", 'd4 d5 c4 e6'],
    ['D31', "Queen's Gambit Declined: Semi-Slav Setup", 'd4 d5 c4 e6 Nc3 c6'],
    ['D35', "Queen's Gambit Declined: Exchange Variation", 'd4 d5 c4 e6 Nc3 Nf6 cxd5 exd5'],
    ['D37', "Queen's Gambit Declined: Main Line", 'd4 d5 c4 e6 Nc3 Nf6 Nf3'],
    ['D43', 'Semi-Slav Defense', 'd4 d5 c4 e6 Nc3 Nf6 Nf3 c6'],
    ['D46', 'Semi-Slav Defense: Main Line', 'd4 d5 c4 e6 Nc3 Nf6 Nf3 c6 e3 Nbd7'],
    ['D53', "Queen's Gambit Declined: Bg5", 'd4 d5 c4 e6 Nc3 Nf6 Bg5'],
    ['D63', "Queen's Gambit Declined: Orthodox Defense", 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3 Nbd7'],

    // Indian Defenses (A45–A79, E00–E99)
    ['A45', 'Indian Defense', 'd4 Nf6'],
    ['A45', 'Trompowsky Attack', 'd4 Nf6 Bg5'],
    ['A46', 'Torre Attack', 'd4 Nf6 Nf3 e6 Bg5'],
    ['A50', 'Indian Defense: Normal Variation', 'd4 Nf6 c4'],
    ['A52', 'Budapest Gambit', 'd4 Nf6 c4 e5'],
    ['A56', 'Benoni Defense', 'd4 Nf6 c4 c5'],
    ['A57', 'Benko Gambit', 'd4 Nf6 c4 c5 d5 b5'],
    ['A60', 'Modern Benoni', 'd4 Nf6 c4 c5 d5 e6'],
    ['A80', 'Dutch Defense', 'd4 f5'],
    ['A85', 'Dutch Defense: Classical/Main Line', 'd4 f5 c4 Nf6 Nc3'],
    ['A87', 'Dutch Defense: Leningrad Variation', 'd4 f5 c4 Nf6 g3 g6 Bg2 Bg7'],

    ['D70', 'Neo-Grünfeld Defense', 'd4 Nf6 c4 g6 g3 d5'],
    ['D80', 'Grünfeld Defense', 'd4 Nf6 c4 g6 Nc3 d5'],
    ['D85', 'Grünfeld Defense: Exchange Variation', 'd4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4 Nxc3 bxc3'],
    ['D90', 'Grünfeld Defense: Three Knights', 'd4 Nf6 c4 g6 Nc3 d5 Nf3 Bg7'],

    ['E00', 'Catalan Opening', 'd4 Nf6 c4 e6 g3'],
    ['E04', 'Catalan Opening: Open Variation', 'd4 Nf6 c4 e6 g3 d5 Bg2 dxc4'],
    ['E06', 'Catalan Opening: Closed Variation', 'd4 Nf6 c4 e6 g3 d5 Bg2 Be7 Nf3'],
    ['E11', 'Bogo-Indian Defense', 'd4 Nf6 c4 e6 Nf3 Bb4+'],
    ['E12', "Queen's Indian Defense", 'd4 Nf6 c4 e6 Nf3 b6'],
    ['E20', 'Nimzo-Indian Defense', 'd4 Nf6 c4 e6 Nc3 Bb4'],
    ['E32', 'Nimzo-Indian Defense: Classical Variation', 'd4 Nf6 c4 e6 Nc3 Bb4 Qc2'],
    ['E46', 'Nimzo-Indian Defense: Rubinstein System', 'd4 Nf6 c4 e6 Nc3 Bb4 e3'],
    ['E60', "King's Indian Defense", 'd4 Nf6 c4 g6'],
    ['E61', "King's Indian Defense: Main Line", 'd4 Nf6 c4 g6 Nc3 Bg7'],
    ['E70', "King's Indian Defense: e4", 'd4 Nf6 c4 g6 Nc3 Bg7 e4'],
    ['E73', "King's Indian Defense: Averbakh Setup", 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Be2'],
    ['E80', "King's Indian Defense: Sämisch Variation", 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 f3'],
    ['E92', "King's Indian Defense: Classical Variation", 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5'],
    ['E97', "King's Indian Defense: Mar del Plata", 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5 O-O Nc6'],

    // --- English & Flank Openings (A00–A39) ---
    ['A00', 'Polish Opening (Orangutan)', 'b4'],
    ['A00', 'Bird Opening', 'f4'],
    ['A00', 'Larsen Opening', 'b3'],
    ['A01', 'Nimzo-Larsen Attack', 'b3 e5'],
    ['A04', 'Réti Opening', 'Nf3'],
    ['A05', 'Réti Opening: King\'s Indian Attack', 'Nf3 Nf6 g3'],
    ['A06', 'Réti Opening: Zukertort-Réti', 'Nf3 d5'],
    ['A07', "King's Indian Attack", 'Nf3 d5 g3'],
    ['A09', 'Réti Opening: Advance', 'Nf3 d5 c4'],
    ['A10', 'English Opening', 'c4'],
    ['A13', 'English Opening: Agincourt Defense', 'c4 e6'],
    ['A15', 'English Opening: Anglo-Indian', 'c4 Nf6'],
    ['A16', 'English Opening: Anglo-Indian, Nc3', 'c4 Nf6 Nc3'],
    ['A20', 'English Opening: Reversed Sicilian', 'c4 e5'],
    ['A22', 'English Opening: Two Knights', 'c4 e5 Nc3 Nf6'],
    ['A25', 'English Opening: Closed', 'c4 e5 Nc3 Nc6'],
    ['A30', 'English Opening: Symmetrical', 'c4 c5'],
    ['A34', 'English Opening: Symmetrical, Nc3', 'c4 c5 Nc3 Nc6']
  ];

  let fenIndex = null;
  const moveIndex = new Map();

  function normalizeFenKey(fen) {
    if (!fen || typeof fen !== 'string') return '';
    const parts = fen.trim().split(/\s+/);
    // Use piece placement, active color, castling rights, en passant square
    return parts.slice(0, 4).join(' ');
  }

  function buildIndices() {
    if (fenIndex !== null) return;
    fenIndex = new Map();

    const ChessCtor =
      typeof root.Chess === 'function'
        ? root.Chess
        : root.chess && typeof root.chess.Chess === 'function'
          ? root.chess.Chess
          : null;

    for (const [eco, name, sanStr] of RAW_OPENINGS) {
      const normalizedMoves = sanStr.trim().replace(/\s+/g, ' ');
      moveIndex.set(normalizedMoves, { eco, name });

      if (ChessCtor) {
        try {
          const game = new ChessCtor();
          const moves = normalizedMoves.split(' ');
          let valid = true;
          for (const m of moves) {
            if (!game.move(m)) {
              valid = false;
              break;
            }
          }
          if (valid) {
            fenIndex.set(normalizeFenKey(game.fen()), { eco, name });
          }
        } catch (_err) {
          // Ignore malformed entry without breaking lookup
        }
      }
    }
  }

  /**
   * Look up an ECO opening by current FEN or SAN move prefix list.
   * @param {{ fen?: string, moves?: string[] }} query
   * @returns {{ eco: string, name: string } | null}
   */
  function lookup(query) {
    buildIndices();
    if (!query) return null;

    if (query.fen) {
      const hit = fenIndex.get(normalizeFenKey(query.fen));
      if (hit) return hit;
    }

    if (Array.isArray(query.moves) && query.moves.length > 0) {
      for (let len = query.moves.length; len >= 1; len--) {
        const prefix = query.moves.slice(0, len).join(' ');
        const hit = moveIndex.get(prefix);
        if (hit) return hit;
      }
    }

    return null;
  }

  root.ChessOpenings = {
    lookup,
    count: RAW_OPENINGS.length
  };
})(typeof window !== 'undefined' ? window : globalThis);
