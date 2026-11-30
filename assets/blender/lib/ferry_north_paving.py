"""Triangulate the surveyed north arcade floors within a measured elevation error."""


def paving_triangles(xs, ys, heights, tolerance):
    """Yield upward triangles on a regular-by-row survey, allowing uneven stations.

    The original terrain has its diagonal between the far-left and near-right
    vertices. A larger patch is allowed only if every sampled point lies close
    enough to the same two replacement triangle planes.
    """
    points = [[(x, y, h) for x, h in zip(xs, row)] for y, row in zip(ys, heights)]
    def patch(i,k,j,l):
        a,b,c,d = points[j][i],points[j][k],points[l][i],points[l][k]
        for row in range(j,l+1):
            v = (ys[row]-ys[j])/(ys[l]-ys[j])
            for col in range(i,k+1):
                u = (xs[col]-xs[i])/(xs[k]-xs[i])
                h = (a[2]+u*(b[2]-a[2])+v*(c[2]-a[2]) if u+v<=1
                     else d[2]+(1-u)*(c[2]-d[2])+(1-v)*(b[2]-d[2]))
                if abs(h-heights[row][col]) <= tolerance or (k==i+1 and l==j+1):
                    continue
                if (xs[k]-xs[i]>=abs(ys[l]-ys[j]) and k>i+1) or l==j+1:
                    m=(i+k)//2
                    yield from patch(i,m,j,l)
                    yield from patch(m,k,j,l)
                else:
                    m=(j+l)//2
                    yield from patch(i,k,j,m)
                    yield from patch(i,k,m,l)
                return
        yield a,c,b
        yield b,c,d
    yield from patch(0,len(xs)-1,0,len(ys)-1)
