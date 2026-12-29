#pragma once
#include "Theme.hpp"
#include "Assets.hpp"
#include "SceneObjects.hpp"
#include <imgui.h>
namespace editor
{
    struct SceneObjectInspector
    {
        std::string          key;
        Json                 draft;
        std::array<float, 3> angles{};
        void                 draw(
                          const Json&                                              node,
                          bool                                                     viewing,
                          const std::string&                                       notice,
                          const std::function<void(Json, double, double, double)>& apply,
                          const std::function<void(bool)>&                         primary,
                          const std::function<void()>&                             capture,
                          const std::function<void()>&                             preview)
        {
            if (key != node.dump())
            {
                key    = node.dump();
                draft  = node.contains("camera") ? node["camera"] : node["light"];
                angles = localAim(node);
                if (node.contains("camera"))
                {
                    draft["verticalFov"] = draft.value("verticalFov", 45.);
                    draft["nearPlane"]   = draft.value("nearPlane", .01);
                    draft["farPlane"]    = draft.value("farPlane", 200.);
                }
            }
            bool camera = node.contains("camera");
            if (!camera)
            {
                draft["width"] = draft.value("width", 1.);
                draft["height"] = draft.value("height", 1.);
                draft["range"]          = draft.value("range", 10.);
                draft["innerConeAngle"] = draft.value("innerConeAngle", .35);
                draft["outerConeAngle"] = draft.value("outerConeAngle", .6);
            }
            ImGui::Separator();
            ImGui::TextUnformatted(camera ? "Scene camera" : "Scene light");
            ImGui::TextDisabled("Local yaw / pitch (degrees)");
            ImGui::SetNextItemWidth(-1);
            ImGui::InputFloat2("##ObjectAim", angles.data());
            auto number = [&](const char* label, const char* field) {
                float value = draft[field];
                ImGui::TextDisabled("%s", label);
                ImGui::SetNextItemWidth(-1);
                if (ImGui::InputFloat((std::string("##Node") + field).c_str(), &value, .1, 1, "%.3f"))
                    draft[field] = value;
            };
            if (camera)
            {
                int         projection = draft["projection"] == "orthographic" ? 1 : 0;
                const char* choices[]{"Perspective", "Orthographic"};
                ImGui::SetNextItemWidth(-1);
                if (editor::theme::combo("##CameraProjection", &projection, choices, 2))
                    draft["projection"] = projection ? "orthographic" : "perspective";
                if (projection)
                    number("Orthographic height", "orthographicSize");
                else
                    number("Target distance", "focusDistance");
                number("Exposure", "exposure");
                number("Vertical FOV (degrees)", "verticalFov");
                number("Near clipping plane", "nearPlane");
                number("Far clipping plane", "farPlane");
                ImGui::TextDisabled("Local roll (degrees)");
                ImGui::SetNextItemWidth(-1);
                ImGui::InputFloat("##CameraRoll", &angles[2], 1, 10, "%.3f");
            }
            else
            {
                int         type = draft["type"] == "point" ? 1 : draft["type"] == "spot" ? 2 : draft["type"] == "rectangle" ? 3 : 0;
                const char* types[]{"Directional", "Point", "Spot", "Rectangle"};
                if (editor::theme::combo(editor::language::text("Light type", "灯光类型"), &type, types, 4))
                {
                    draft["type"] = type == 1 ? "point" : type == 2 ? "spot" : type == 3 ? "rectangle" : "directional";
                }
                if (type)
                    number("Range (0 = unlimited)", "range");
                if (type == 3)
                {
                    number("Emitter width", "width");
                    number("Emitter height", "height");
                    ImGui::InputFloat("Local roll (degrees)", &angles[2], 1, 10, "%.3f");
                }
                if (type == 2)
                    for (const char* field : {"innerConeAngle", "outerConeAngle"})
                    {
                        float degrees = draft[field].get<float>() * 180.f / 3.141592653589793f;
                        if (ImGui::InputFloat(
                              field == std::string("innerConeAngle") ? "Inner half angle (degrees)"
                                                                     : "Outer half angle (degrees)",
                              &degrees,
                              1,
                              5))
                            draft[field] = degrees * 3.141592653589793 / 180;
                    }
                float color[3];
                for (int k = 0; k < 3; k++)
                    color[k] = assets::linearToSRGB(draft["color"][k]);
                ImGui::TextDisabled("%s", editor::language::text("Color", "颜色"));
                ImGui::SetNextItemWidth(-1);
                if (ImGui::ColorEdit3("##NodeLightColor", color, ImGuiColorEditFlags_DisplayHex))
                    for (int k = 0; k < 3; k++)
                        draft["color"][k] = assets::srgbToLinear(color[k]);
                number("Intensity", "intensity");
                bool shadows = draft["shadows"];
                if (ImGui::Checkbox("Node shadows", &shadows))
                    draft["shadows"] = shadows;
                if (type != 3)
                    number("Shadow softness", "softness");
                ImGui::TextWrapped(
                  "Per-light shadows for all types. Point/spot softness uses a world-space source disk. Static opaque "
                  "scenes only.");
            }
            if (ImGui::Button("Apply node settings", {-1, 29}))
                apply(draft, angles[0], angles[1], angles[2]);
            bool active = camera ? node["camera"]["primary"].get<bool>() : node["light"]["active"].get<bool>();
            if (ImGui::Button(
                  camera ? (active ? "Unset main camera" : "Set main camera")
                         : (active ? "Disable light" : "Enable light"),
                  {-1, 29}))
                primary(!active);
            if (camera)
            {
                ImGui::BeginDisabled(viewing);
                if (ImGui::Button("Capture editor view", {-1, 29}))
                    capture();
                ImGui::EndDisabled();
                ImGui::BeginDisabled(!active);
                if (ImGui::Button(viewing ? "Return to editor view" : editor::language::text("Preview main camera", "预览主相机"), {-1, 29}))
                    preview();
                ImGui::EndDisabled();
                if (!notice.empty())
                    ImGui::TextWrapped("%s", notice.c_str());
            }
            ImGui::Separator();
        }
    };
} // namespace editor
