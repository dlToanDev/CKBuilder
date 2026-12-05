#include <stdint.h>

// CKBuilder - Week 04
// Lesson 05: Cycle Optimization
// Time Complexity: O(n)

uint64_t calculate_sum(uint32_t n) {
    uint64_t sum = 0;

    for (uint64_t i = 1; i <= n; i++) {
        sum += i;
    }

    return sum;
}
