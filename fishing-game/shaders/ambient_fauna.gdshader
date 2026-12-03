shader_type canvas_item;

uniform int species;
uniform vec4 atlas_region;
uniform float swim_time;
uniform float emission = 0.0;
varying vec2 body_uv;

void vertex() {
	vec2 p = VERTEX + vec2(0.5);
	body_uv = p;
	float t = swim_time;
	if (species == 1 || species == 4 || species == 9) {
		float bend = (species == 1) ? 0.15 : 0.045;
		VERTEX.y += sin(5.5 * p.x + t * 2.1) * (1.0 - p.x) * bend;
	} else if (species == 0) {
		float pulse = sin(t * 2.1);
		VERTEX.x += (p.x - 0.5) * pulse * 0.12;
		VERTEX.y += p.y * p.y * sin(t * 2.1 - p.y * 2.0) * 0.075;
	} else if (species == 6) {
		float fins = smoothstep(0.08, 0.43, abs(p.x - 0.5)) * (1.0 - smoothstep(0.05, 0.43, p.y));
		VERTEX.y += fins * sin(t * 3.3) * 0.12 + p.y * p.y * sin(t * 2.0 + p.x * 4.0) * 0.025;
	} else if (species == 2 || species == 5) {
		VERTEX.x += (1.0 - p.y) * sin(t * 0.95 + p.x * 3.0) * 0.034;
	} else if (species == 3) {
		vec2 arm = p - vec2(0.5);
		VERTEX += vec2(-arm.y, arm.x) * length(arm) * sin(t * 0.72 + p.x * 6.0) * 0.12;
	} else {
		VERTEX.x += p.y * p.y * sin(t + p.x * 4.0) * 0.022;
	}
	UV = atlas_region.xy + p * atlas_region.zw;
}

void fragment() {
	if (species == 9) {
		// 只增强灯笼鱼侧腹的发光器，轮廓和透明鳍仍使用原图。
		float row = 0.485 - 0.12 * (body_uv.x - 0.3);
		vec2 d = vec2((fract((body_uv.x - 0.30) * 19.0 + 0.5) - 0.5) / 19.0, (body_uv.y - row) * 0.33);
		float organs = (1.0 - smoothstep(0.004, 0.013, length(d)))
			* smoothstep(0.27, 0.31, body_uv.x) * (1.0 - smoothstep(0.74, 0.78, body_uv.x));
		COLOR.rgb += vec3(0.35, 0.91, 1.0) * organs * emission;
	}
}
