interface W {
  getU32(a: number): number;
  setU32(a: number, b: number): void;
}
type N = readonly number[];
export declare function mode(a: DataView, b: number): number;
export declare function prepare(a: DataView, b: number): void;
export declare function seat(a: W, b: readonly N[], c: number, d: number): boolean;
export declare function open(a: N, b: number): boolean;
export declare function seatInner(a: W, b: N, c: number, d: number): boolean;
export declare function pool(a: N, b: number): number[];
