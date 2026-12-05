#include <stdint.h>

// CKBuilder - Week 04
// Lesson 05: Cycle Optimization
// Time Complexity: O(1)

uint64_t calculate_sum(uint32_t n) {
    uint64_t value = n;

    return value * (value + 1) / 2;
}
