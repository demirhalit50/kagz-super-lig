import { tailor, type TailorInput } from "./kit-tailor";

/** Forma hesabı ayrı iş parçacığında: yüklenirken ekran takılmaz (kit-cloth.ts çağırır). */
const scope = self as unknown as {
  onmessage: ((e: MessageEvent<TailorInput & { id: number }>) => void) | null;
  postMessage(message: unknown, transfer: Transferable[]): void;
};
scope.onmessage = ({ data: { id, ...input } }) => {
  const result = tailor(input);
  const buffers = [result.front, result.back, result.sample].flatMap((p) =>
    p ? [p.data.buffer as ArrayBuffer] : [],
  );
  scope.postMessage({ id, result }, buffers);
};
