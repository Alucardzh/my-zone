// 星球的大气边缘光：套在星球外面、放大到 RENDER.atmosphereScale 的一层背面网格，菲涅尔着色。
// 画的是背面（远离镜头的那一侧球面）：被星球本体挡住的部分过不了深度测试，露出来的只有轮廓外的那一圈。
// 几何体共享星球的球体，材质每颗星球一份——颜色跟着状态色过渡（见 StarScene.createPlanet 与 update）。
// 着色器编译错误只会在浏览器控制台里出现，这里没法离线校验。

import * as THREE from 'three'
import { RENDER } from '../settings'
import type { Disposable } from './assets'

// three 会给 ShaderMaterial 的着色器前置一段声明（precision、modelViewMatrix / projectionMatrix /
// normalMatrix、position / normal 等），下面不重复声明它们

const vertexShader = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vViewDirection;

  void main() {
    vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
    // 镜头空间里的法线，和「表面上指向镜头」的方向
    vNormal = normalize(normalMatrix * normal);
    vViewDirection = normalize(-viewPosition.xyz);
    gl_Position = projectionMatrix * viewPosition;
  }
`

const fragmentShader = /* glsl */ `
  uniform vec3 color;
  uniform float opacity;
  uniform float fresnelPower;

  varying vec3 vNormal;
  varying vec3 vViewDirection;

  void main() {
    // 菲涅尔项：视线越掠过表面（法线越垂直于视线）越亮
    float grazing = clamp(1.0 - abs(dot(normalize(vNormal), normalize(vViewDirection))), 0.0, 1.0);
    float fresnel = pow(grazing, fresnelPower);
    gl_FragColor = vec4(color, opacity * fresnel);
  }
`

/** 大气边缘光的材质：只画背面、叠加混合、不写深度；登记进 disposables，由调用方释放 */
export const createAtmosphereMaterial = (color: number, disposables: Disposable[]): THREE.ShaderMaterial => {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      color: { value: new THREE.Color(color) },
      opacity: { value: RENDER.atmosphereOpacity },
      fresnelPower: { value: RENDER.atmospherePower }
    },
    vertexShader,
    fragmentShader,
    side: THREE.BackSide,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  })
  disposables.push(material)
  return material
}
