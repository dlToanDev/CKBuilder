#include "wasm-rt.h"

extern int main(void);

static bool initialized = false;
uint32_t wasm_rt_call_stack_depth = 0;

static __attribute__((noreturn))
void ckb_exit(int code) {
    register long a0 __asm__("a0") = code;
    register long a7 __asm__("a7") = 93;

    __asm__ volatile(
        "ecall"
        :
        : "r"(a0), "r"(a7)
        : "memory"
    );

    __builtin_unreachable();
}

void wasm_rt_init(void) {
    initialized = true;
}

bool wasm_rt_is_initialized(void) {
    return initialized;
}

void wasm_rt_free(void) {
    initialized = false;
}

void wasm_rt_trap(wasm_rt_trap_t code) {
    ckb_exit(100 + (int)code);
}

void _start(void) {
    ckb_exit(main());
}