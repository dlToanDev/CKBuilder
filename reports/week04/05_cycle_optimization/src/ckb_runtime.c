extern int main(void);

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

void _start(void) {
    ckb_exit(main());
}
