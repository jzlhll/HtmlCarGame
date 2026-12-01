shader_type canvas_item;

uniform vec4 atlas_region;
uniform float current_time = 0.0;
uniform float tidal_current = 0.0;
uniform float flex = 0.03;

void vertex() {
	vec2 local_uv = VERTEX + vec2(0.5);
	float height = 1.0 - local_uv.y;
	float weight = smoothstep(0.08, 1.0, height);
	float phase = MODEL_MATRIX[3].x * 0.004;
	float swell = sin(current_time * 0.91 + phase - height * 0.85);
	float ripple = sin(current_time * 1.67 + phase + local_uv.x * 3.5 - height * 1.45);
	VERTEX.x += flex * weight * (swell + 0.24 * ripple + 2.4 * tidal_current);
	VERTEX.y += 0.10 * flex * weight * swell * (local_uv.x - 0.5);
	UV = atlas_region.xy + local_uv * atlas_region.zw;
}
