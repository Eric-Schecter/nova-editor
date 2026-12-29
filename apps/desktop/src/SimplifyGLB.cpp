#include "SimplifyGLB.hpp"
#include "ConvertGLTF.hpp"

#include <meshoptimizer.h>
#include <numeric>

namespace editor::assets
{
    namespace
    {
        using Indices = std::vector<unsigned int>;

        size_t number(const Json& value)
        {
            if (!value.is_number_unsigned() || value.get<uint64_t>() > maxBytes)
                throw std::runtime_error("Invalid GLB accessor or buffer range");
            return value.get<size_t>();
        }

        struct Stream
        {
            size_t         id, count, components, componentSize;
            int            type;
            bool           normalized;
            meshopt_Stream bytes;

            const unsigned char* at(size_t vertex) const
            {
                return static_cast<const unsigned char*>(bytes.data) + vertex * bytes.stride;
            }

            double read(size_t vertex, size_t component = 0) const
            {
                auto p = at(vertex) + component * componentSize;
                switch (type)
                {
                case 5120: return int8_t(*p);
                case 5121: return *p;
                case 5122: return int16_t(p[0] | p[1] << 8);
                case 5123: return p[0] | p[1] << 8;
                case 5125: return uint32_t(p[0]) | uint32_t(p[1]) << 8 | uint32_t(p[2]) << 16 | uint32_t(p[3]) << 24;
                default:
                    float f;
                    std::memcpy(&f, p, sizeof(f));
                    if (!std::isfinite(f))
                        throw std::runtime_error("Non-finite vertex attribute");
                    return f;
                }
            }

            float metric(size_t vertex, size_t component) const
            {
                const auto n = read(vertex, component);
                if (!normalized)
                    return float(n);
                switch (type)
                {
                case 5120: return std::max(-1.f, float(n / 127));
                case 5121: return float(n / 255);
                case 5122: return std::max(-1.f, float(n / 32767));
                case 5123: return float(n / 65535);
                default: throw std::runtime_error("Invalid normalized attribute");
                }
            }
        };

        Stream stream(const GLB& glb, size_t id)
        {
            const auto&  a     = glb.json.at("accessors").at(id);
            const auto&  v     = glb.json.at("bufferViews").at(number(a.at("bufferView")));
            const auto   type  = a.at("componentType").get<int>();
            const size_t width = type == 5120 || type == 5121   ? 1
                                 : type == 5122 || type == 5123 ? 2
                                 : type == 5125 || type == 5126 ? 4
                                                                : 0;
            const auto&  shape = a.at("type");
            const size_t dim   = shape == "SCALAR" ? 1
                                 : shape == "VEC2" ? 2
                                 : shape == "VEC3" ? 3
                                 : shape == "VEC4" ? 4
                                                   : 0;
            const auto   size = width * dim, count = number(a.at("count"));
            const auto   offset = a.contains("byteOffset") ? number(a.at("byteOffset")) : 0;
            const auto   start  = v.contains("byteOffset") ? number(v.at("byteOffset")) : 0;
            const auto   stride = v.contains("byteStride") ? number(v.at("byteStride")) : size;
            const auto len = number(v.at("byteLength")), total = number(glb.json.at("buffers").at(0).at("byteLength"));
            if (
              v.at("buffer") != 0 || !size || !count || stride < size || stride > 252 || stride % width
              || (start + offset) % width || (size >= 4 && ((start + offset) % 4 || stride % 4))
              || start > total || len > total - start || offset > len || size > len - offset
              || count - 1 > (len - offset - size) / stride)
                throw std::runtime_error("Invalid geometry buffer range");
            return {
              id,
              count,
              dim,
              width,
              type,
              a.value("normalized", false),
              {glb.bin.data() + start + offset, size, stride}};
        }

        // Preserve every attribute seam when welding. Simplification selects a
        // subset of the original vertices, so UVs, colors and tangent signs
        // are copied exactly instead of synthesized from the new positions.
        Indices reduce(Indices& indices, const std::map<std::string, Stream>& attrs, int percent)
        {
            const auto&                 pos = attrs.at("POSITION");
            std::vector<meshopt_Stream> streams;
            for (auto& [name, s] : attrs)
            {
                if (s.count != pos.count)
                    throw std::runtime_error("Mismatched vertex attribute counts");
                streams.push_back(s.bytes);
            }
            Indices    remap(pos.count);
            const auto n = meshopt_generateVertexRemapMulti(
              remap.data(), indices.data(), indices.size(), pos.count, streams.data(), streams.size());
            Indices vertices(n);
            for (auto& i : indices)
            {
                const auto id = remap[i];
                vertices[id]  = i;
                i             = id;
            }
            const auto target = std::max<size_t>(1, indices.size() / 3 * percent / 100) * 3;
            if (target >= indices.size())
                return vertices;

            std::vector<float> positions, attributes, weights;
            positions.reserve(n * 3);
            for (auto v : vertices)
                for (size_t axis = 0; axis < 3; ++axis)
                    positions.push_back(pos.metric(v, axis));
            std::vector<const Stream*> channels;
            for (const auto* name : {"NORMAL", "TEXCOORD_0"})
            {
                const auto it = attrs.find(name);
                if (it == attrs.end())
                    continue;
                const bool normal = it->first == "NORMAL";
                if (it->second.components != (normal ? 3 : 2))
                    throw std::runtime_error("Invalid normal or UV");
                channels.push_back(&it->second);
                weights.insert(weights.end(), it->second.components, normal ? .5f : .25f);
            }
            attributes.reserve(n * weights.size());
            for (auto v : vertices)
                for (const auto* channel : channels)
                    for (size_t d = 0; d < channel->components; ++d)
                        attributes.push_back(channel->metric(v, d));
            Indices    result(indices.size());
            const auto length = meshopt_simplifyWithAttributes(
              result.data(),
              indices.data(),
              indices.size(),
              positions.data(),
              n,
              sizeof(float) * 3,
              attributes.data(),
              weights.size() * sizeof(float),
              weights.data(),
              weights.size(),
              nullptr,
              target,
              .01f,
              0,
              nullptr);
            if (!length || length == indices.size())
                return vertices;
            result.resize(length);
            const auto used = meshopt_optimizeVertexFetchRemap(remap.data(), result.data(), length, n);
            Indices    compact(used);
            for (auto& i : result)
            {
                compact[remap[i]] = vertices[i];
                i                 = remap[i];
            }
            indices.swap(result);
            return compact;
        }

        // Build new geometry outside the source BIN so reading an interleaved
        // stream cannot be invalidated by allocation of its replacement.
        void emit(GLB& glb, Bytes& data, const Stream& stream, const Indices& vertices)
        {
            const auto   stride = (stream.bytes.size + 3) & ~size_t(3);
            const size_t len    = stride * vertices.size();
            const auto   base   = data.size();
            if (base + len > maxBytes)
                throw std::runtime_error("Optimized geometry exceeds 128 MiB");
            data.resize(base + len);
            auto&               a      = glb.json.at("accessors").at(stream.id);
            const bool          bounds = a.contains("max") || a.contains("min");
            std::vector<double> low(stream.components, INFINITY), high(stream.components, -INFINITY);
            for (size_t i = 0; i < vertices.size(); ++i)
            {
                std::memcpy(data.data() + base + i * stride, stream.at(vertices[i]), stream.bytes.size);
                if (bounds)
                    for (size_t d = 0; d < stream.components; ++d)
                    {
                        auto x  = stream.read(vertices[i], d);
                        low[d]  = std::min(low[d], x);
                        high[d] = std::max(high[d], x);
                    }
            }
            if (a.contains("min"))
                a["min"] = low;
            if (a.contains("max"))
                a["max"] = high;
            auto& views = glb.json.at("bufferViews");
            a.erase("byteOffset");
            a["bufferView"] = views.size();
            a["count"]      = vertices.size();
            Json view{{"buffer", 0}, {"byteOffset", glb.bin.size() + base}, {"byteLength", len}, {"target", 34962}};
            if (stride != stream.bytes.size)
                view["byteStride"] = stride;
            views.push_back(std::move(view));
        }

        void emitIndices(GLB& glb, Bytes& data, Json& p, const Indices& indices, size_t vertices)
        {
            auto& accessors = glb.json.at("accessors");
            auto& views     = glb.json.at("bufferViews");
            if (!p.contains("indices"))
            {
                p["indices"] = accessors.size();
                accessors.push_back({{"type", "SCALAR"}});
            }
            auto&        a     = accessors.at(number(p.at("indices")));
            const size_t width = vertices <= 65535 ? 2 : 4;
            const auto   start = data.size(), len = indices.size() * width;
            if (start + len > maxBytes)
                throw std::runtime_error("Optimized geometry exceeds 128 MiB");
            data.resize(start + ((len + 3) & ~size_t(3)));
            for (size_t i = 0; i < indices.size(); ++i)
                for (size_t b = 0; b < width; ++b)
                    data[start + i * width + b] = static_cast<unsigned char>(indices[i] >> (8 * b));
            a.erase("byteOffset");
            a["bufferView"]    = views.size();
            a["count"]         = indices.size();
            a["componentType"] = width == 2 ? 5123 : 5125;
            if (a.contains("min"))
                a["min"] = {0};
            if (a.contains("max"))
                a["max"] = {vertices - 1};
            views.push_back(
              {{"buffer", 0}, {"byteOffset", glb.bin.size() + start}, {"byteLength", len}, {"target", 34963}});
        }
    } // namespace

    SimplifyResult simplifyGLB(const Bytes& input, int percent)
    {
        if (percent != 25 && percent != 50 && percent != 75 && percent != 100)
            throw std::runtime_error("Invalid simplification percentage");
        auto  glb = readGLB(input);
        auto& doc = glb.json;
        if (!glb.extra.empty() || !doc.contains("meshes") || !doc.contains("accessors") || !doc.contains("bufferViews"))
            throw std::runtime_error("Choose a self-contained GLB with uncompressed meshes");
        if (doc.contains("images"))
            for (const auto& image : doc.at("images"))
                if (image.contains("uri") && image.at("uri").get<std::string>().find("data:") != 0)
                    throw std::runtime_error("Textures must be embedded in the GLB");
        if (doc.contains("extensionsUsed"))
            for (const auto& ext : doc.at("extensionsUsed"))
                if (
                  ext == "EXT_meshopt_compression" || ext == "KHR_meshopt_compression"
                  || ext == "KHR_draco_mesh_compression" || ext == "EXT_structural_metadata")
                    throw std::runtime_error("This GLB geometry extension is not supported");
        auto&            accessors  = doc.at("accessors");
        auto&            meshes     = doc.at("meshes");
        const auto       bufferSize = number(doc.at("buffers").at(0).at("byteLength"));
        std::set<size_t> protectedMeshes, oldViews;
        for (size_t i = 0; i < doc.at("bufferViews").size(); ++i)
        {
            const auto& v     = doc.at("bufferViews").at(i);
            const auto  start = v.contains("byteOffset") ? number(v.at("byteOffset")) : 0;
            if (
              v.at("buffer") != 0 || v.contains("extensions") || start > bufferSize || !number(v.at("byteLength"))
              || number(v.at("byteLength")) > bufferSize - start)
                throw std::runtime_error("Invalid or compressed buffer view");
            oldViews.insert(i);
        }
        // Shared accessors and deformable meshes retain their original vertex
        // order, including simulation ranges stored in node metadata.
        std::vector<size_t> refs(accessors.size());
        auto                use = [&](const Json& id) { ++refs.at(number(id)); };
        for (const auto& mesh : meshes)
            for (const auto& p : mesh.at("primitives"))
            {
                if (p.contains("extensions") && p.at("extensions").contains("KHR_draco_mesh_compression"))
                    throw std::runtime_error("Draco GLB geometry is not supported");
                for (const auto& id : p.at("attributes"))
                    use(id);
                if (p.contains("indices"))
                    use(p.at("indices"));
                if (p.contains("targets"))
                    for (const auto& target : p.at("targets"))
                        for (const auto& id : target)
                            use(id);
            }
        if (doc.contains("nodes"))
            for (const auto& node : doc.at("nodes"))
            {
                if (
                  node.contains("mesh")
                  && (node.contains("skin") || (node.contains("extras") && node.at("extras").contains("sailRanges"))))
                    protectedMeshes.insert(number(node.at("mesh")));
                if (node.contains("extensions") && node.at("extensions").contains("EXT_mesh_gpu_instancing"))
                    for (const auto& id : node.at("extensions").at("EXT_mesh_gpu_instancing").at("attributes"))
                        use(id);
            }
        if (doc.contains("skins"))
            for (const auto& skin : doc.at("skins"))
                if (skin.contains("inverseBindMatrices"))
                    use(skin.at("inverseBindMatrices"));
        if (doc.contains("animations"))
            for (const auto& anim : doc.at("animations"))
                for (const auto& sampler : anim.at("samplers"))
                {
                    use(sampler.at("input"));
                    use(sampler.at("output"));
                }

        SimplifyResult result;
        Bytes          data;
        auto           eligible = [&](size_t id) {
            const auto& a = accessors.at(id);
            return refs.at(id) == 1 && a.contains("bufferView") && !a.contains("sparse");
        };
        for (size_t mi = 0; mi < meshes.size(); ++mi)
            for (auto& p : meshes.at(mi).at("primitives"))
            {
                if (p.value("mode", 4) != 4)
                    continue;
                const auto& attrs   = p.at("attributes");
                const bool  indexed = p.contains("indices");
                const auto  source  = number(indexed ? p.at("indices") : attrs.at("POSITION"));
                const auto  count   = number(accessors.at(source).at("count"));
                if (!count || count % 3)
                    throw std::runtime_error("Invalid triangle count");
                result.beforeTriangles += count / 3;
                result.afterTriangles += count / 3;
                // Bound temporary adjacency and remap allocations independently of compressed index widths.
                if (
                  protectedMeshes.count(mi) || p.contains("targets") || attrs.size() > 16 || !eligible(source)
                  || count > 12000000)
                    continue;
                bool skip = false;
                for (auto it = attrs.begin(); it != attrs.end(); ++it)
                    if (!eligible(number(*it)) || it.key().find("JOINTS_") == 0 || it.key().find("WEIGHTS_") == 0)
                        skip = true;
                if (skip)
                    continue;
                std::map<std::string, Stream> streams;
                for (auto it = attrs.begin(); it != attrs.end(); ++it)
                    streams.emplace(it.key(), stream(glb, number(*it)));
                const auto& pos         = streams.at("POSITION");
                const auto  vertexCount = pos.count;
                if (pos.type != 5126 || pos.components != 3 || vertexCount > 2000000)
                    continue;
                Indices indices;
                if (indexed)
                {
                    const auto src = stream(glb, source);
                    if (
                      src.components != 1 || src.normalized
                      || doc.at("bufferViews").at(number(accessors.at(source).at("bufferView"))).contains("byteStride")
                      || (src.type != 5121 && src.type != 5123 && src.type != 5125))
                        throw std::runtime_error("Invalid index accessor");
                    indices.resize(count);
                    for (size_t i = 0; i < count; ++i)
                    {
                        indices[i] = static_cast<unsigned int>(src.read(i));
                        if (indices[i] >= vertexCount)
                            throw std::runtime_error("Vertex index out of range");
                    }
                }
                else
                {
                    indices.resize(count);
                    std::iota(indices.begin(), indices.end(), 0u);
                }
                auto vertices = reduce(indices, streams, percent);
                if (
                  vertices.size() == vertexCount && indices.size() == count
                  && (!indexed || accessors.at(source).at("componentType") != 5125 || vertexCount > 65535))
                    continue;
                result.afterTriangles -= (count - indices.size()) / 3;
                for (const auto& [name, s] : streams)
                    emit(glb, data, s, vertices);
                emitIndices(glb, data, p, indices, vertices.size());
            }

        if (!result.beforeTriangles)
            throw std::runtime_error("No triangle meshes to optimize");
        if (!data.empty())
        {
            glb.bin.insert(glb.bin.end(), data.begin(), data.end());
            glb.bin                               = compactSplitBuffer(doc, glb.bin, std::move(oldViews));
            doc.at("buffers").at(0)["byteLength"] = glb.bin.size();
            if (glb.bin.size() < input.size())
                result.bytes = writeGLB(glb);
        }
        if (result.bytes.empty() || result.bytes.size() >= input.size())
        {
            result.bytes          = input;
            result.afterTriangles = result.beforeTriangles;
        }
        return result;
    }
} // namespace editor::assets
