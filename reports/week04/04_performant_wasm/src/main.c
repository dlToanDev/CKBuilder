#include "benchmark.h"

int main(void) {
    wasm_rt_init();

    w2c_benchmark instance;
    wasm2c_benchmark_instantiate(&instance);

    const u32 inputs[] = {
        0, 10, 100, 1000, 10000
    };

    const u32 expected[] = {
        0, 285, 328350, 332833500, 2570853208u
    };

    for (int i = 0; i < 5; i++) {
        u32 result = w2c_benchmark_benchmark(
            &instance, inputs[i]
        );

        if (result != expected[i]) {
            return i + 1;
        }
    }

    wasm2c_benchmark_free(&instance);
    wasm_rt_free();

    return 0;
}
