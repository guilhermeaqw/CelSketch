export type Rect = { x: number; y: number; width: number; height: number };

export class TileGrid {
  readonly width: number;
  readonly height: number;
  readonly size: number;
  readonly count: number;
  private readonly columns: number;

  constructor(width: number, height: number, size: number) {
    if (!Number.isSafeInteger(width) || width < 0 ||
        !Number.isSafeInteger(height) || height < 0 ||
        !Number.isSafeInteger(size) || size <= 0) {
      throw new RangeError('Expected nonnegative integer dimensions and a positive integer tile size');
    }
    this.width = width;
    this.height = height;
    this.size = size;
    this.columns = Math.ceil(width / size);
    this.count = this.columns * Math.ceil(height / size);
    if (!Number.isSafeInteger(this.count)) throw new RangeError('Too many tiles');
  }

  // Clip before rounding outwards. Right and bottom edges are exclusive.
  keys({ x, y, width, height }: Rect): number[] {
    const left = Math.max(0, x);
    const top = Math.max(0, y);
    const right = Math.min(this.width, x + width);
    const bottom = Math.min(this.height, y + height);
    if (!(left < right && top < bottom)) return [];

    const firstColumn = Math.floor(left / this.size);
    const endColumn = Math.ceil(Math.ceil(right) / this.size);
    const endRow = Math.ceil(Math.ceil(bottom) / this.size);
    const keys: number[] = [];
    for (let row = Math.floor(top / this.size); row < endRow; row++) {
      const offset = row * this.columns;
      for (let column = firstColumn; column < endColumn; column++) {
        keys.push(offset + column);
      }
    }
    return keys;
  }

  rect(key: number): Rect {
    if (!Number.isInteger(key) || key < 0 || key >= this.count) {
      throw new RangeError('Tile key outside document');
    }
    const x = (key % this.columns) * this.size;
    const y = Math.floor(key / this.columns) * this.size;
    return {
      x, y,
      width: Math.min(this.size, this.width - x),
      height: Math.min(this.size, this.height - y)
    };
  }
}
