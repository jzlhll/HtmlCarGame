shader_type canvas_item;
uniform float swim_time = 0.0;
uniform float fish_width = 280.0;
uniform float tail_rate = 6.0;
uniform bool starwing = false;
uniform bool wide_fins = false;
uniform float wing_open = 1.0;
uniform float hit = 0.0;
uniform bool reduce_flash = false;
varying vec4 vertex_color;
varying float surface_light;
void vertex() {
	vertex_color = COLOR;
	vec2 local = VERTEX / fish_width;
	float tail = 1.0 - smoothstep(-0.5, 0.18, local.x);
	float beat = sin(swim_time * tail_rate + tail * 3.2);
	VERTEX.y += beat * tail * tail * fish_width * (wide_fins ? 0.017 : 0.052);
	float fin = smoothstep(0.07, 0.32, abs(local.y));
	float stroke = sin(swim_time * (wide_fins ? 2.6 : 4.4) - local.x * 4.0 - fin * 1.4);
	if (wide_fins) {
		VERTEX.y *= 1.0 - fin * (0.48 * (1.0 - wing_open) + 0.12 * (1.0 - stroke));
		VERTEX.x -= fish_width * fin * (0.055 * (1.0 - wing_open) + stroke * 0.024);
	} else {
		VERTEX.y += sign(local.y) * fin * stroke * fish_width * 0.009;
	}
	float flank = 1.0 - smoothstep(0.02, 0.18, abs(local.y + 0.04 + beat * 0.025));
	surface_light = flank * (0.035 + 0.018 * beat) + fin * stroke * 0.045;
}
void fragment() {
	vec4 c = texture(TEXTURE, UV);
	c.rgb *= vec3(1.0) + surface_light * vec3(0.72, 0.94, 1.0);
	c.rgb = mix(c.rgb, vec3(0.65, 1.0, 0.95), hit * (reduce_flash ? 0.18 : 0.55));
	if (starwing) {
		vec2 step_uv = TEXTURE_PIXEL_SIZE * 14.0;
		float interior = min(texture(TEXTURE, UV + vec2(step_uv.x, 0.0)).a, texture(TEXTURE, UV - vec2(step_uv.x, 0.0)).a);
		interior = min(interior, min(texture(TEXTURE, UV + vec2(0.0, step_uv.y)).a, texture(TEXTURE, UV - vec2(0.0, step_uv.y)).a));
		float rim = smoothstep(0.03, 0.72, c.a - interior);
		float wave = reduce_flash ? 0.47 : 0.47 + 0.19 * sin(swim_time * 2.2 - UV.x * 6.0 + UV.y * 5.0);
		float blue = smoothstep(0.03, 0.24, c.b - c.r);
		c.rgb = mix(c.rgb, vec3(0.25, 0.94, 1.0), blue * wave);
		c.rgb = mix(c.rgb, vec3(1.0, 0.90, 0.51), rim * 0.93);
	}
	COLOR = c * vertex_color;
}
