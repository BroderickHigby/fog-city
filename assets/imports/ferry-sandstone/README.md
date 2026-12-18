# Ferry Building sandstone

Rob Tuytel created [Sandstone Blocks 08](https://polyhaven.com/a/sandstone_blocks_08), released by Poly Haven under [CC0](https://polyhaven.com/license). The Ferry Building uses these three 1K material maps for the south arcade ashlar and related stone finishes. The diffuse map supplies stone and mortar variation, the OpenGL normal map supplies matched relief, and the packed map supplies roughness.

The [committed WebPs](../../../public/textures/ferry-sandstone) preserve every decoded RGB value in the original diffuse, normal and packed maps. The [manifest](manifest.json) records the upstream, decoded RGB and lossless WebP hashes for each. A normal Blender export reads those files directly, including on an offline machine.

The optional [acquisition script](prepare.py) verifies the published sources and recreates the WebPs with Pillow. Use `python prepare.py --from-dir /path/to/originals` for an offline reconstruction from the three original upstream files, or `python prepare.py` to retrieve them from Poly Haven. The original JPEGs stay out of the game checkout.
