# Lily's Desktop VRM Renderer - Development Log

## 🔍 Development Summary & Bug Report (Black Model Issue)

**Goal:** To investigate why the VRM avatar models, particularly `Lily.vrm`, appear black when rendered on the transparent canvas, despite the renderer successfully loading the model data.

**Timeline:** [Date of Investigation]

### 🔬 Investigation Steps Performed:

1.  **Initial State:** The avatar model loads but displays as black or very dark (low opacity).
2.  **File Inspection:** Initial checks confirmed that all examined VRM files (`Lily.vrm`, `3.vrm`, etc.) are **self-contained**; they do not rely on external image files not bundled within the VRM package.
3.  **Rendering Test:** We tested switching between different models (`3.vrm`, `6.vrm`, `Lily.vrm`) and confirmed they all load and run the animation loop successfully. This ruled out general renderer failure.
4.  **Deep VRM Structure Analysis (GLTF Parsing):** We used a custom parser to inspect the inner structure of the GLTF data within the VRM files.

### 💡 Final Diagnosis: Texture/Material Loading Failure

The investigation strongly points to a **texture loading failure** within the VRM file's materials, not a general rendering bug.

*   **Observation:** Materials (like `N00_000_00_Face_00_SKIN`) are correctly defined to *use* textures (`baseColorTexture`), and the VRM structure contains placeholders for these images.
*   **Critical Finding:** When inspecting the image metadata, the `URI` for these referenced textures consistently appears as **`None`**.

**Conclusion:** The VRM model's internal map tells the renderer to use a texture, but the actual image file that should provide the color data is missing or improperly linked within the VRM package. The renderer consequently falls back to a default material state, which is appearing black/transparent.

### ✅ Next Steps for Resolution

*   **For Model Creators:** Ensure that all textures referenced by the material definition (`pbrMetallicRoughness`) are correctly embedded and linked inside the VRM file.
*   **For Developers:** Consider implementing a runtime debug mode to explicitly sample and log the `baseColorFactor` used by materials instead of just relying on texture existence.
```