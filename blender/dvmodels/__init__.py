"""Scripted Blender models for Đốt vía online.

Every module here runs inside Blender's bundled Python (``bpy``, ``bmesh`` and
``numpy`` are available). Geometry is modelled in Blender coordinates (Z up,
the front of the courtyard faces -Y); the glTF exporter converts to Y up, so a
Blender point (x, y, z) lands at (x, z, -y) in Three.js.
"""
