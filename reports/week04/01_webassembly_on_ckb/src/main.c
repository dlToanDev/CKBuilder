#include "fib.h"
#include "wasm-rt.h"

int main(void) {
    wasm_rt_init();

    w2c_fib module;
    wasm2c_fib_instantiate(&module);

    const unsigned int inputs[] = {0, 1, 5, 10, 20};
    const unsigned int expected[] = {0, 1, 5, 55, 6765};

    int result = 0;

    for (int i = 0; i < 5; i++) {
        if (w2c_fib_fib(&module, inputs[i]) != expected[i]) {
            result = i + 1;
            break;
        }
    }

    wasm2c_fib_free(&module);
    wasm_rt_free();

    return result;
}