#pragma once
#include "Assets.hpp"

namespace editor::assets
{
    struct SimplifyResult
    {
        Bytes  bytes;
        size_t beforeTriangles = 0, afterTriangles = 0;
    };

    // 100 keeps all triangles. Lower targets are subject to geometric error limits.
    SimplifyResult simplifyGLB(const Bytes& input, int percent);
} // namespace editor::assets
