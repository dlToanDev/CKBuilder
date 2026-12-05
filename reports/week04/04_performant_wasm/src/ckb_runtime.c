#include "wasm-rt.h"

extern int main(void);

static bool initialized = false;
uint32_t wasm_rt_call_stack_depth = 0;

static uint8_t memory_storage[1];
static wasm_rt_funcref_t table_storage[1];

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

/* Zero-page memory for this benchmark. */
void wasm_rt_allocate_memory(
    wasm_rt_memory_t *memory,
    uint64_t initial_pages,
    uint64_t max_pages,
    bool is64
) {
    if (initial_pages != 0 || is64) {
        ckb_exit(110);
    }

    memory->data = memory_storage;
    memory->pages = initial_pages;
    memory->max_pages = max_pages;
    memory->size = 0;
    memory->is64 = is64;
}

void wasm_rt_free_memory(
    wasm_rt_memory_t *memory
) {
    memory->data = 0;
    memory->pages = 0;
    memory->size = 0;
}

/* Fixed-size table for this benchmark. */
void wasm_rt_allocate_funcref_table(
    wasm_rt_funcref_table_t *table,
    uint32_t elements,
    uint32_t max_elements
) {
    if (elements > 1 || elements > max_elements) {
        ckb_exit(111);
    }

    table_storage[0] = (wasm_rt_funcref_t){0};

    table->data = table_storage;
    table->size = elements;
    table->max_size = max_elements;
}

void wasm_rt_free_funcref_table(
    wasm_rt_funcref_table_t *table
) {
    table->data = 0;
    table->size = 0;
}

void _start(void) {
    ckb_exit(main());
}
