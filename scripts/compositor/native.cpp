#include <algorithm>
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>
using Clock = std::chrono::steady_clock;
// Straight RGBA over opaque paper. The first plane must be opaque.
static void compose(const uint8_t* src, uint8_t* out, size_t bytes, int layers) {
    std::memcpy(out, src, bytes);
    for(int layer=1; layer<layers; ++layer) {
        src += bytes;
        for(size_t i=0; i<bytes; i+=4) {
            const int a=src[i+3];
            if (!a) continue;
            for(size_t k=i;k<i+3;k++)
                out[k]=(src[k]*a+out[k]*(255-a)+127)/255;
        }
    }
}
int main(int argc,char** argv) {
    if(argc!=4) return 1;
    const int width=std::atoi(argv[1]);
    if(width!=1920 && width!=3840) return 2;
    const size_t bytes=size_t(width)*(width*9/16)*4;
    constexpr int layers=5;
    std::vector<uint8_t> src(bytes*layers),out(bytes);
    auto f=std::fopen(argv[2],"rb");
    if(!f || std::fread(src.data(),1,src.size(),f)!=src.size()) return 3;
    std::fclose(f);
    for(int n=-3;n<20;n++) {
        auto start=Clock::now();
        compose(src.data(),out.data(),bytes,layers);
        double ms=std::chrono::duration<double,std::milli>(Clock::now()-start).count();
        if(n>=0) std::printf("%.4f\n",ms);
    }
    f=std::fopen(argv[3],"wb");
    if(!f || std::fwrite(out.data(),1,bytes,f)!=bytes) return 4;
    return std::fclose(f);
}
