import { deflateRawSync, inflateRawSync } from "node:zlib";
import { setImmediate } from "node:timers/promises";

const MiB = 1024 ** 2;
function measure(work, bytes) {
    const start = performance.now();
    let count = 0,
        elapsed;
    do {
        work();
        count++;
        elapsed = performance.now() - start;
    } while (elapsed < 90);
    return (count * bytes * 1000) / (MiB * elapsed);
}

// Uma thread. Reutilize os buffers grandes e ceda o controle entre medições
// para que o executor possa tratar sinais e conferir a trava.
export async function probe(guard, keys) {
    if (process.availableMemory() < 256 * MiB)
        throw Error("Benchmark suspenso. Menos de 256 MiB disponíveis.");
    const source = Buffer.alloc(8 * MiB),
        target = Buffer.alloc(source.length);
    for (let i = 0; i < source.length; i++)
        source[i] = (i * 31) ^ (i >>> 8) ^ (i >>> 15);
    const block = source.subarray(0, MiB / 2);
    const cpu = () => {
        if (!inflateRawSync(deflateRawSync(block)).equals(block))
            throw Error("Dados divergentes na descompressão.");
    };
    const copy = () => source.copy(target);
    const samples = {};
    if (keys.includes("cpu")) samples.cpu = [];
    if (keys.includes("ram")) samples.ram = [];
    for (let i = 0; i <= 7; i++) {
        guard();
        const c = samples.cpu && measure(cpu, block.length);
        await setImmediate();
        guard();
        const m = samples.ram && measure(copy, source.length);
        if (samples.ram && !source.equals(target))
            throw Error("Cópia de memória divergente.");
        if (i) {
            samples.cpu?.push(c);
            samples.ram?.push(m);
        }
        await setImmediate();
    }
    guard();
    return samples;
}
