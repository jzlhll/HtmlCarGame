shader_type canvas_item;
render_mode unshaded, blend_add;

uniform float water_time = 0.0;
uniform float dusk = 0.0;
uniform float night = 0.0;
uniform bool calm = false;
uniform bool low_detail = false;

void fragment() {
	vec2 p = UV;
	float t = water_time * (calm ? 0.15 : 0.33);
	float swell = sin(11.0 * p.x + t * 0.53) + 0.5 * sin(17.0 * p.x - t * 0.39);
	float source_x = 0.34 + 0.44 * dusk + 0.065 * sin(t * 0.12);
	float slant = mix(0.13, -0.48, dusk);
	float u = (p.x - source_x - p.y * slant) / (0.32 + 0.42 * p.y);
	float envelope = exp(-u * u * 1.9);
	float bands = 0.5 + 0.5 * sin(u * 27.0 + 1.5 * sin(u * 8.1 + t * 0.29) + swell * 0.28);
	float shafts = envelope * (0.09 + 0.20 * bands * bands) * (1.0 - smoothstep(0.06, 0.83, p.y));

	// 上沿水面反光与海床焦散共用涌浪相位，投影按海床远近逐渐放大。
	float ceiling = 1.0 - smoothstep(0.01, 0.143, p.y);
	float ripple = 0.5 + 0.5 * sin(p.y * 167.0 + swell * 2.3 - t * 1.2);
	float glints = ceiling * envelope * (0.055 + 0.24 * pow(ripple, 5.0));
	float sand = smoothstep(0.35, 0.63, p.y);
	float lace = 0.0;
	if (!low_detail && sand > 0.0) {
		vec2 floor_uv = vec2((p.x - 0.5) * 15.0, 5.4) / (0.28 + p.y);
		float a = sin(floor_uv.x * 3.0 + sin(floor_uv.y * 3.0 - t * 0.34));
		float b = cos(floor_uv.y * 4.3 + sin(floor_uv.x * 2.2 + t * 0.45) + t * 0.22);
		lace = (1.0 - smoothstep(0.0, 0.31, abs(a + 0.78 * b))) * sand * 0.112;
	}
	vec3 sunlight = mix(vec3(0.83, 0.99, 0.91), vec3(1.0, 0.57, 0.28), dusk);
	float energy = (shafts + glints + lace) * (1.0 - night) * (calm ? 0.58 : 1.0);
	COLOR = vec4(sunlight, energy);
}
