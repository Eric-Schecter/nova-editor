#include "SimplifyGLB.hpp"
#include <iostream>

using namespace editor::assets;
using editor::Json;

void require(bool value, const char* message)
{
    if (!value)
        throw std::runtime_error(message);
}

void rejects(const GLB& doc)
{
    const auto input = writeGLB(doc);
    try
    {
        simplifyGLB(input, 50);
    }
    catch (const std::exception&)
    {
        return;
    }
    throw std::runtime_error("Invalid input accepted");
}

size_t offset(const GLB& doc, const Json& accessor)
{
    const auto& view = doc.json.at("bufferViews").at(accessor.at("bufferView").get<size_t>());
    return view.value("byteOffset", size_t(0)) + accessor.value("byteOffset", size_t(0));
}

int main(int argc, char** argv)
{
    try
    {
        require(argc == 2, "Fixtures required");
        auto geometry                           = defaultGeometry("plane");
        geometry["parameters"]["widthSegments"] = 20;
        geometry["parameters"]["depthSegments"] = 20;
        auto       doc                          = readGLB(makePrimitive(geometry));
        const auto checker                      = readBytes(std::filesystem::path(argv[1]) / "checker.png");
        doc                                     = applyTexture(doc, "baseColor", checker);
        auto& json                              = doc.json;
        auto& views                             = json["bufferViews"];
        auto& accessors                         = json["accessors"];
        auto& prim                              = json["meshes"][0]["primitives"][0];

        // A packed RGB attribute with four-byte alignment and a color seam.
        Bytes colors(2400 * 4, 128);
        colors[12]                    = 255;
        prim["attributes"]["COLOR_0"] = 3;
        accessors.push_back(
          {{"bufferView", views.size()},
           {"componentType", 5121},
           {"type", "VEC3"},
           {"normalized", true},
           {"count", 2400}});
        views.push_back(
          {{"buffer", 0},
           {"byteOffset", appendBin(doc, colors)},
           {"byteLength", colors.size()},
           {"byteStride", 4},
           {"target", 34962}});

        // A translation track shares a single view between two accessors.
        Bytes keys(32);
        put32(keys, 4, 0x3f800000);
        put32(keys, 20, 0x3f800000);
        accessors.push_back(
          {{"bufferView", views.size()},
           {"componentType", 5126},
           {"type", "SCALAR"},
           {"count", 2},
           {"min", {0}},
           {"max", {1}}});
        accessors.push_back(
          {{"bufferView", views.size()}, {"componentType", 5126}, {"type", "VEC3"}, {"count", 2}, {"byteOffset", 8}});
        views.push_back({{"buffer", 0}, {"byteOffset", appendBin(doc, keys)}, {"byteLength", keys.size()}});
        json["animations"] = Json::parse(R"([{"samplers":[{"input":4,"output":5}],
            "channels":[{"sampler":0,"target":{"node":0,"path":"translation"}}]}])");

        const auto input  = writeGLB(doc);
        const auto welded = simplifyGLB(input, 100);
        require(
          welded.beforeTriangles == 800 && welded.afterTriangles == 800 && welded.bytes.size() < input.size(),
          "Lossless welding failed");
        const auto  result = readGLB(welded.bytes);
        const auto& data   = result.json.at("accessors");
        const auto  index  = offset(result, data.at(6));
        require(data.at(6).at("componentType") == 5123, "Index width");
        const auto& rgb = result.json.at("bufferViews").at(data.at(3).at("bufferView").get<size_t>());
        require(rgb.at("byteStride") == 4 && data.at(3).at("normalized") == true, "RGB layout");
        for (size_t i = 0; i < 2400; ++i)
        {
            const auto vertex = size_t(result.bin.at(index + 2 * i)) + 256u * result.bin.at(index + 2 * i + 1);
            require(vertex < data.at(0).at("count").get<size_t>(), "Invalid welded index");
            for (size_t id = 0; id < 4; ++id)
            {
                const size_t size = id == 3 ? 3 : id == 2 ? 8 : 12;
                const auto   src  = offset(doc, accessors.at(id)) + i * (id == 3 ? 4 : 32);
                const auto   dst  = offset(result, data.at(id)) + vertex * (id == 3 ? 4 : size);
                for (size_t j = 0; j < size; ++j)
                    require(doc.bin.at(src + j) == result.bin.at(dst + j), "Weld changed an attribute or winding");
            }
        }
        for (const auto ratio : {75, 50, 25})
        {
            const auto reduced = simplifyGLB(welded.bytes, ratio);
            require(
              reduced.afterTriangles > 0 && reduced.afterTriangles < 800 && reduced.bytes.size() < welded.bytes.size(),
              "Indexed simplification failed");
            const auto output = readGLB(reduced.bytes);
            for (const auto name : {"nodes", "materials", "animations", "textures"})
                require(json.at(name) == output.json.at(name), "Changed scene metadata");
            const auto image = offset(output, output.json.at("images").at(0));
            const auto track = offset(output, output.json.at("accessors").at(4));
            require(std::equal(checker.begin(), checker.end(), output.bin.begin() + image), "Changed image");
            require(std::equal(keys.begin(), keys.end(), output.bin.begin() + track), "Changed keyframes");
        }

        auto protect = [](const GLB& doc) {
            const auto source = writeGLB(doc);
            require(simplifyGLB(source, 25).bytes == source, "Changed protected primitive");
        };
        json["nodes"][0]["extras"]["sailRanges"] = Json::array();
        protect(doc);
        json["nodes"][0].erase("extras");
        json["nodes"][0]["skin"] = 0;
        protect(doc);
        json["nodes"][0].erase("skin");
        prim["targets"] = Json::array({{{"POSITION", 0}}});
        protect(doc);
        prim.erase("targets");
        const auto shared = prim;
        json["meshes"][0]["primitives"].push_back(shared);
        protect(doc);
        auto bad          = result;
        bad.bin.at(index) = bad.bin.at(index + 1) = 255;
        rejects(bad);
        bad                                       = result;
        bad.json["accessors"][6]["componentType"] = 5122;
        rejects(bad);
        bad                               = result;
        bad.json["accessors"][0]["count"] = 1500000;
        rejects(bad);
        bad                        = result;
        bad.json["extensionsUsed"] = {"EXT_meshopt_compression"};
        rejects(bad);
        std::cout << "GLB simplification contract passed\n";
        return 0;
    }
    catch (const std::exception& e)
    {
        std::cerr << e.what() << '\n';
        return 1;
    }
}
