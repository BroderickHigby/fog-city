// Types for parked.mjs (the garage's parked-car list and stand-in mesh), for the TypeScript tests.
export declare const LANDMARK_NAME: string;
export declare const FAR_FROM_M: number;
export declare const FAR_TO_M: number;
export declare const CARS_M: number;
export interface ParkedCar { x: number; y: number; z: number; yaw: number; color: string; scale: number; shade: number; roof: boolean }
export declare function parkedPlacements(extras: unknown): ParkedCar[];
export declare function standInCar(): { positions: Float32Array; normals: Float32Array; grey: Float32Array };
