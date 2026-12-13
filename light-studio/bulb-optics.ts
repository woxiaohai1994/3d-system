// Deterministic backward ray tracing for a hollow, concentric glass envelope.
// Distances are in outer bulb radii. A transparent plate has no background
// image to refract; escaped scene transmission is carried in the alpha channel.
export const bulbOptics = `
const float glassIOR = 1.50;
const float innerRadius = .953;

// The surface normal points into the incident medium.
float fresnel(float cosine, float eta) {
  float ci = clamp(cosine, 0., 1.);
  float sin2 = eta * eta * (1. - ci * ci);
  if (sin2 >= 1.) return 1.;
  float ct = sqrt(1. - sin2);
  float rs = (eta * ci - ct) / (eta * ci + ct);
  float rp = (ci - eta * ct) / (ci + eta * ct);
  return .5 * (rs * rs + rp * rp);
}

float sphereHit(vec3 origin, vec3 dir, float sphereRadius, float root) {
  float b = dot(origin, dir);
  float discriminant = b*b + sphereRadius*sphereRadius - dot(origin,origin);
  return -b + root * sqrt(max(0., discriminant));
}

// Large studio sources reflected in the bulb. Their angular extent, and the
// width of the rough-glass response, stay fixed in object space during a loop.
float panel(vec3 dir, vec3 centre, float width, float height) {
  vec3 side = normalize(cross(vec3(0.,1.,0.),centre));
  vec3 up = cross(centre,side);
  vec2 q = vec2(dot(dir,side)/width, dot(dir,up)/height);
  return exp(-dot(q,q)) * smoothstep(.1,.65,dot(dir,centre));
}
float studio(vec3 dir) {
  float rough = 1. + 1.4*frost;
  return (.012 + (7.4*panel(dir,normalize(vec3(-.66,.55,-.52)),.54*rough,.15*rough)
               + 2.8*panel(dir,normalize(vec3(.78,-.30,-.46)),.13*rough,.44*rough))
               / (rough*rough));
}

vec3 linearRGB(vec3 c) {
  return mix(c/12.92, pow((c+.055)/1.055, vec3(2.4)), step(vec3(.04045),c));
}
vec3 displayRGB(vec3 c) {
  return mix(c*12.92,1.055*pow(max(c,vec3(0.)),vec3(1./2.4))-.055,step(vec3(.0031308),c));
}

// Optical depth and emitted radiance are integrated along the refracted chord.
// A smooth unresolved light distribution has no filament silhouette. Two
// Gaussian integrals give it a broad luminous body and a softer hot centre.
float gaussianChord(float impact2, float halfChord, float falloff) {
  float x = halfChord*sqrt(falloff);
  float t = 1./(1.+.3275911*x);
  float erf = 1.-(((((1.061405429*t-1.453152027)*t)+1.421413741)*t
                       -.284496736)*t+.254829592)*t*exp(-x*x);
  return sqrt(3.14159265/falloff)*exp(-falloff*impact2)*erf;
}

// Returns display-referred premultiplied RGB and coverage for one camera ray.
vec4 traceBulb(vec2 xy, vec3 tint, vec3 dye, float drive) {
  if (dot(xy,xy) >= 1.) return vec4(0.);
  const vec3 eyeDir = vec3(0.,0.,-1.);
  vec3 eye = vec3(xy,2.);
  vec3 front = eye + eyeDir*sphereHit(eye,eyeDir,1.,-1.);
  float outerF = fresnel(front.z,1./glassIOR);
  vec3 wallDir = refract(eyeDir,front,1./glassIOR);
  float thickness = sphereHit(front,wallDir,innerRadius,-1.);
  vec3 inside = front + thickness*wallDir;
  vec3 n = inside/innerRadius;
  float innerF = fresnel(-dot(wallDir,n),glassIOR);
  float wallT = exp(-mix(.25,4.2,frost)*thickness);
  float again = 1./max(.0001,1.-outerF*innerF*wallT*wallT);
  float intoBulb = (1.-outerF)*(1.-innerF)*wallT*again;

  // Geometric series of all specular returns in the wall. For concentric
  // interfaces every return has the same incident angle and optical length.
  float wallFront = (1.-outerF)*(1.+innerF*wallT)*again;
  float wallRear = (1.-innerF)*(1.+outerF*wallT)*again;
  float returnToAir = innerF + (1.-innerF)*(1.-innerF)*outerF*wallT*wallT*again;
  float body = 1.-exp(-drive);
  vec3 wallLight = mix(dye,tint,.70)*drive*mix(5.4,1.3,frost);
  // The frosted wall also scatters low-level ambient studio illumination.
  wallLight += vec3(.085)*frost;
  vec3 wallEmission = wallLight*(1.-wallT);
  vec3 radiance = wallFront*wallEmission;

  vec3 bounceDir = reflect(wallDir,n);
  vec3 exitPoint = inside + bounceDir*sphereHit(inside,bounceDir,1.,1.);
  vec3 glintDir = refract(bounceDir,-normalize(exitPoint),glassIOR);
  float innerGlint = (1.-outerF)*(1.-outerF)*innerF*wallT*wallT*again;
  radiance += vec3(1.)*(outerF*studio(reflect(eyeDir,front)) + innerGlint*studio(glintDir));

  // Both reflected and transmitted rays can escape to unknown footage. A
  // reusable plate must leave those directions transparent, including the
  // total-internal-reflection band at the rim. Only absorption and the known
  // studio/emitter radiance contribute opacity there.
  float sceneEscape = outerF + innerGlint;
  if (innerF < 1.) {
    vec3 inDir = refract(wallDir,n,glassIOR);
    float chord = sphereHit(inside,inDir,innerRadius,1.);
    float halfChord = .5*chord;
    vec3 midpoint = inside + halfChord*inDir;
    float b2 = dot(midpoint,midpoint);
    float broad = gaussianChord(b2,halfChord,mix(1.75,.72,frost));
    float hot = gaussianChord(b2,halfChord,mix(4.6,2.15,frost));
    float volumeT = exp(-.025*chord);
    vec3 warmCore = mix(tint,vec3(max(max(tint.r,tint.g),tint.b)),mix(.87,.72,frost)*body);
    vec3 source = drive*(mix(dye,tint,.46)*broad*.64 + warmCore*hot*mix(3.1,2.35,frost));
    float roundTrip = returnToAir*volumeT;
    radiance += intoBulb*(source*sqrt(volumeT) + volumeT*wallRear*wallEmission)
                / max(.0001,1.-roundTrip);
    sceneEscape += intoBulb*intoBulb*volumeT / max(.0001,1.-roundTrip);
  }
  // Bright channels approach the display white point under high exposure.
  // At lower exposures the shared shoulder preserves the selected hue.
  float peak = max(max(radiance.r,radiance.g),radiance.b);
  vec3 mapped = mix(radiance/(1.+peak),radiance/(1.+radiance),.72*smoothstep(.8,5.,peak));
  vec3 rgb = displayRGB(mapped);
  float alpha = max((1.-sceneEscape)*mix(1.,.65,frost),max(max(rgb.r,rgb.g),rgb.b));
  return vec4(rgb,clamp(alpha,0.,1.));
}
`
