function solveLinearSystem(matrix, values) {
  const size = values.length;
  const augmented = matrix.map((row, index) => [...row, values[index]]);

  for (let column = 0; column < size; column += 1) {
    let pivotRow = column;
    for (let row = column + 1; row < size; row += 1) {
      if (Math.abs(augmented[row][column]) > Math.abs(augmented[pivotRow][column])) {
        pivotRow = row;
      }
    }

    if (Math.abs(augmented[pivotRow][column]) < 1e-10) {
      throw new Error('The selected board corners do not form a usable quadrilateral.');
    }

    [augmented[column], augmented[pivotRow]] = [augmented[pivotRow], augmented[column]];
    const divisor = augmented[column][column];
    for (let entry = column; entry <= size; entry += 1) {
      augmented[column][entry] /= divisor;
    }

    for (let row = 0; row < size; row += 1) {
      if (row === column) continue;
      const factor = augmented[row][column];
      for (let entry = column; entry <= size; entry += 1) {
        augmented[row][entry] -= factor * augmented[column][entry];
      }
    }
  }

  return augmented.map((row) => row[size]);
}

export function createBoardTransform(corners) {
  if (!Array.isArray(corners) || corners.length !== 4) {
    throw new TypeError('Select four board corners.');
  }

  const source = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1]
  ];
  const rows = [];
  const values = [];

  for (let index = 0; index < 4; index += 1) {
    const [x, y] = source[index];
    const { x: u, y: v } = corners[index];
    if (!Number.isFinite(u) || !Number.isFinite(v)) {
      throw new TypeError('Board corners must have finite coordinates.');
    }
    rows.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    values.push(u);
    rows.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    values.push(v);
  }

  return solveLinearSystem(rows, values);
}

export function projectBoardPoint(transform, x, y) {
  if (!Array.isArray(transform) || transform.length !== 8) {
    throw new TypeError('A board transform must contain eight coefficients.');
  }

  const denominator = transform[6] * x + transform[7] * y + 1;
  if (Math.abs(denominator) < 1e-10) {
    throw new Error('The requested board point cannot be projected.');
  }

  return {
    x: (transform[0] * x + transform[1] * y + transform[2]) / denominator,
    y: (transform[3] * x + transform[4] * y + transform[5]) / denominator
  };
}

export function squareCenter(square, orientation = 'white') {
  if (typeof square !== 'string' || !/^[a-h][1-8]$/.test(square)) {
    throw new TypeError('Move contains an invalid chess square.');
  }

  const file = square.charCodeAt(0) - 97;
  const rank = Number(square[1]);
  if (orientation === 'black') {
    return { x: (7 - file + 0.5) / 8, y: (rank - 0.5) / 8 };
  }
  return { x: (file + 0.5) / 8, y: (8 - rank + 0.5) / 8 };
}
