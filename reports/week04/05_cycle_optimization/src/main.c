#include <stdint.h>

extern uint64_t calculate_sum(uint32_t n);

int main(void) {
    const uint32_t inputs[] = {
        0, 10, 100, 1000, 10000, 100000
    };

    const uint64_t expected[] = {
        0ULL,
        55ULL,
        5050ULL,
        500500ULL,
        50005000ULL,
        5000050000ULL
    };

    for (int i = 0; i < 6; i++) {
        uint64_t result = calculate_sum(inputs[i]);

        if (result != expected[i]) {
            return i + 1;
        }
    }

    return 0;
}
